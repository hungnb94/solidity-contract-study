import { verifyContract } from "@nomicfoundation/hardhat-verify/verify";
import hre, { network } from "hardhat";

import { deploymentPath, readDeployment } from "./lib/deployments.js";

const connection = await network.create();
const { networkName } = connection;
await connection.close();
if (networkName !== "sepolia") {
  throw new Error("Verification needs --network sepolia");
}

const { contracts, constructorArgs, couponDistributor } = await readDeployment(
  deploymentPath(networkName),
);
const distributor = couponDistributor.version === 1 ? "CouponDistributor" : "CouponDistributorV2";

const targets = [
  { name: "MockUSD", address: contracts.mockUSD },
  { name: "BalanceHistoryModule", address: contracts.balanceHistoryModule },
  { name: "BondSale", address: contracts.bondSale, constructorArgs: constructorArgs.bondSale },
  { name: distributor, address: couponDistributor.implementation },
];

for (const { name, address, constructorArgs = [] } of targets) {
  await verifyContract(
    { address, constructorArgs, contract: `contracts/${name}.sol:${name}` },
    hre,
  );
}
