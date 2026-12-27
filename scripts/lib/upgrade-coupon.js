import { upgrades as upgradesFor } from "@openzeppelin/hardhat-upgrades";
import hre from "hardhat";

import { readDeployment, writeDeployment } from "./deployments.js";

const TARGET_VERSION = 2;

export async function upgradeCouponDistributor({ connection, deploymentFile }) {
  const { ethers } = connection;
  const deployment = await readDeployment(deploymentFile);
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  if (chainId !== deployment.chainId) {
    throw new Error(`${deploymentFile} is for chain ${deployment.chainId}, not ${chainId}`);
  }
  const address = deployment.contracts.couponDistributor;
  if (deployment.couponDistributor.version >= TARGET_VERSION) {
    return { upgraded: false, address };
  }

  const current = await ethers.getContractAt("CouponDistributor", address);
  const couponsBefore = await current.couponCount();

  const upgrades = await upgradesFor(hre, connection);
  const next = await upgrades.upgradeProxy(
    address,
    await ethers.getContractFactory("CouponDistributorV2"),
    { kind: "uups" },
  );
  await next.deployTransaction.wait();

  const couponsAfter = await next.couponCount();
  if (couponsAfter !== couponsBefore) {
    throw new Error(`Coupon count changed during the upgrade: ${couponsBefore} to ${couponsAfter}`);
  }

  const version = await next.version();
  const implementation = await upgrades.erc1967.getImplementationAddress(address);
  if (
    version !== BigInt(TARGET_VERSION) ||
    implementation === deployment.couponDistributor.implementation
  ) {
    throw new Error(`${address} still runs the old implementation`);
  }

  deployment.couponDistributor = { version: TARGET_VERSION, implementation };
  await writeDeployment(deploymentFile, deployment, { overwrite: true });
  return { upgraded: true, address };
}
