import { expect } from "chai";
import { network } from "hardhat";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { deployBondSystem } from "../scripts/lib/bond.js";
import {
  deploymentPath,
  readDeployment,
  writeDeployment,
} from "../scripts/lib/deployments.js";

describe("Bond system deployment", () => {
  let connection, ethers, directory, owner, agent, claimSigner, deployment, contracts;

  before(async () => {
    connection = await network.create();
    ethers = connection.ethers;
    [owner, agent, claimSigner] = await ethers.getSigners();
    directory = await mkdtemp(join(tmpdir(), "bond-deploy-"));
    ({ deployment, contracts } = await deployBondSystem(connection));
  });

  after(async () => {
    await connection.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("separates the owner from the agent", async () => {
    const { token, identityRegistry, bondSale } = contracts;

    expect(await token.isAgent(agent.address)).to.equal(true);
    expect(await token.isAgent(await bondSale.getAddress())).to.equal(true);
    expect(await token.isAgent(owner.address)).to.equal(false);
    expect(await identityRegistry.isAgent(agent.address)).to.equal(true);
    expect(await identityRegistry.isAgent(owner.address)).to.equal(false);
  });

  it("leaves the system ready to sell and pay coupons", async () => {
    const { token, bondSale, mockUSD, couponDistributor, balanceHistoryModule } = contracts;

    expect(await token.paused()).to.equal(false);
    expect(await bondSale.price()).to.equal(100_000_000n);
    expect(await bondSale.maxSupply()).to.equal(1_000n);
    expect(await mockUSD.balanceOf(owner.address)).to.equal(1_000_000_000_000n);
    expect(await couponDistributor.owner()).to.equal(owner.address);
    expect(await couponDistributor.history()).to.equal(await balanceHistoryModule.getAddress());
  });

  it("records addresses, roles and constructor arguments", async () => {
    expect(deployment.chainId).to.equal(31337);
    expect(deployment.roles).to.deep.equal({
      owner: owner.address,
      agent: agent.address,
      claimSigner: claimSigner.address,
      treasury: owner.address,
    });
    for (const address of [
      ...Object.values(deployment.contracts),
      deployment.couponDistributor.implementation,
    ]) {
      expect(await ethers.provider.getCode(address)).to.not.equal("0x");
    }
    expect(deployment.constructorArgs.bondSale).to.deep.equal([
      deployment.contracts.token,
      deployment.contracts.mockUSD,
      owner.address,
      "100000000",
      "1000",
    ]);
    expect(deployment.deploymentBlock).to.be.at.most(await ethers.provider.getBlockNumber());
  });

  it("writes a file it can read back, and replaces it on the local chain", async () => {
    const file = deploymentPath("localhost", directory);

    await writeDeployment(file, deployment);
    await writeDeployment(file, deployment);

    expect(await readDeployment(file)).to.deep.equal(deployment);
  });

  it("never overwrites a deployment outside the local chain", async () => {
    const file = deploymentPath("sepolia", directory);
    const first = { ...deployment, network: "sepolia", chainId: 11155111 };
    await writeDeployment(file, first);

    let failure;
    try {
      await writeDeployment(file, { ...first, deploymentBlock: 0 });
    } catch (error) {
      failure = error;
    }

    expect(failure?.message).to.include("Refusing to overwrite");
    expect(await readDeployment(file)).to.deep.equal(first);
  });

  it("keeps the owner as agent when both roles share a key", async () => {
    const shared = await network.create();
    try {
      const [sole] = await shared.ethers.getSigners();

      const result = await deployBondSystem(shared, { agentAddress: sole.address });

      expect(await result.contracts.token.isAgent(sole.address)).to.equal(true);
      expect(await result.contracts.identityRegistry.isAgent(sole.address)).to.equal(true);
    } finally {
      await shared.close();
    }
  });
});
