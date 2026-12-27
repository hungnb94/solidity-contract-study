import { upgrades as upgradesFor } from "@openzeppelin/hardhat-upgrades";
import hre from "hardhat";

import { LOCAL_CHAIN_ID } from "./deployments.js";
import { deployTrexSuite } from "./trex.js";

const PRICE = 100_000_000n;
const MAX_SUPPLY = 1_000n;
const OWNER_CASH = 1_000_000_000_000n;

const send = async (transaction) => (await transaction).wait();

async function defaultRoles(ethers, chainId) {
  const [owner, agent, claimSigner] = await ethers.getSigners();
  if (chainId === LOCAL_CHAIN_ID) {
    return { agentAddress: agent.address, claimSignerAddress: claimSigner.address };
  }
  return {
    agentAddress: process.env.SEPOLIA_AGENT_ADDRESS || owner.address,
    claimSignerAddress: process.env.SEPOLIA_CLAIM_SIGNER_ADDRESS || owner.address,
  };
}

export async function deployBondSystem(connection, options = {}) {
  const { ethers, networkName } = connection;
  const [owner] = await ethers.getSigners();
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const roles = { ...(await defaultRoles(ethers, chainId)), ...options };
  const agentAddress = ethers.getAddress(roles.agentAddress);
  const claimSignerAddress = ethers.getAddress(roles.claimSignerAddress);

  const deploy = async (name, args = []) => {
    const contract = await ethers.deployContract(name, args, owner);
    await contract.waitForDeployment();
    return contract;
  };
  const deploymentBlock = (await ethers.provider.getBlockNumber()) + 1;

  const usd = await deploy("MockUSD");
  await send(usd.mint(owner.address, OWNER_CASH));
  const history = await deploy("BalanceHistoryModule");

  const suite = await deployTrexSuite({
    ethers,
    owner,
    claimSignerAddress,
    agentAddresses: [...new Set([agentAddress, owner.address])],
    moduleAddresses: [await history.getAddress()],
  });
  const { token, identityRegistry, compliance, idFactory, claimIssuer } = suite;
  await send(token.unpause());

  const bondSaleArgs = [
    await token.getAddress(),
    await usd.getAddress(),
    owner.address,
    PRICE,
    MAX_SUPPLY,
  ];
  const sale = await deploy("BondSale", bondSaleArgs);
  await send(token.addAgent(await sale.getAddress()));

  const upgrades = await upgradesFor(hre, connection);
  const distributor = await upgrades.deployProxy(
    await ethers.getContractFactory("CouponDistributor", owner),
    [await usd.getAddress(), await history.getAddress(), await token.getAddress()],
    { kind: "uups" },
  );
  await distributor.waitForDeployment();

  if (agentAddress !== owner.address) {
    await send(token.removeAgent(owner.address));
    await send(identityRegistry.removeAgent(owner.address));
  }

  const contracts = {
    mockUSD: usd,
    balanceHistoryModule: history,
    token,
    identityRegistry,
    compliance,
    idFactory,
    claimIssuer,
    bondSale: sale,
    couponDistributor: distributor,
  };
  const addresses = {};
  for (const [name, contract] of Object.entries(contracts)) {
    addresses[name] = await contract.getAddress();
  }

  const deployment = {
    network: networkName,
    chainId,
    deploymentBlock,
    roles: {
      owner: owner.address,
      agent: agentAddress,
      claimSigner: claimSignerAddress,
      treasury: owner.address,
    },
    contracts: addresses,
    couponDistributor: {
      version: 1,
      implementation: await upgrades.erc1967.getImplementationAddress(addresses.couponDistributor),
    },
    constructorArgs: { bondSale: bondSaleArgs.map(String) },
  };
  return { deployment, contracts };
}
