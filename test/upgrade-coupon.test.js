import { upgrades as upgradesFor } from "@openzeppelin/hardhat-upgrades";
import { expect } from "chai";
import hre, { network } from "hardhat";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { deployBondSystem } from "../scripts/lib/bond.js";
import {
  deploymentPath,
  readDeployment,
  writeDeployment,
} from "../scripts/lib/deployments.js";
import { approveInvestor } from "../scripts/lib/kyc.js";
import { upgradeCouponDistributor } from "../scripts/lib/upgrade-coupon.js";

describe("Coupon distributor upgrade script", () => {
  let connection, ethers, directory, deploymentFile, contracts, deployment, investor;

  before(async () => {
    connection = await network.create();
    ethers = connection.ethers;
    const [owner, agent, claimSigner, alice] = await ethers.getSigners();
    investor = alice;
    directory = await mkdtemp(join(tmpdir(), "bond-upgrade-"));
    deploymentFile = deploymentPath("localhost", directory);
    ({ deployment, contracts } = await deployBondSystem(connection));
    await writeDeployment(deploymentFile, deployment);

    await approveInvestor({ ethers, ...contracts, owner, agent, claimSigner, investor });
    await contracts.token.connect(agent).mint(investor.address, 10n);
    const recordBlock = await ethers.provider.getBlockNumber();
    await contracts.mockUSD.approve(deployment.contracts.couponDistributor, 50_000_000n);
    await contracts.couponDistributor.declareCoupon(recordBlock, 5_000_000n);
    await contracts.couponDistributor.connect(investor).claim(0);
  });

  after(async () => {
    await connection.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("upgrades to V2 and keeps coupons and claims", async () => {
    const result = await upgradeCouponDistributor({ connection, deploymentFile });

    const distributor = await ethers.getContractAt("CouponDistributorV2", result.address);
    expect(result.upgraded).to.equal(true);
    expect(await distributor.version()).to.equal(2n);
    expect(await distributor.couponCount()).to.equal(1n);
    expect(await distributor.claimed(0, investor.address)).to.equal(true);

    const written = await readDeployment(deploymentFile);
    expect(written.couponDistributor.version).to.equal(2);
    expect(written.couponDistributor.implementation).to.not.equal(
      deployment.couponDistributor.implementation,
    );
    expect(written.contracts).to.deep.equal(deployment.contracts);
  });

  it("sends nothing when run again", async () => {
    const before = await ethers.provider.getBlockNumber();

    const result = await upgradeCouponDistributor({ connection, deploymentFile });

    expect(result.upgraded).to.equal(false);
    expect(await ethers.provider.getBlockNumber()).to.equal(before);
  });
});

describe("Coupon distributor upgrade script on a chain that mines late", () => {
  let connection, directory;

  before(async () => {
    connection = await network.create();
    directory = await mkdtemp(join(tmpdir(), "bond-upgrade-late-"));
  });

  after(async () => {
    await connection.close();
    await rm(directory, { recursive: true, force: true });
  });

  it("records V2 only once the upgrade transaction is mined", async () => {
    const { ethers } = connection;
    const deploymentFile = deploymentPath("localhost", directory);
    const { deployment } = await deployBondSystem(connection);
    await writeDeployment(deploymentFile, deployment);
    // Deployed beforehand so that the upgrade itself is the only transaction left pending.
    const upgrades = await upgradesFor(hre, connection);
    const implementation = await upgrades.deployImplementation(
      await ethers.getContractFactory("CouponDistributorV2"),
      { kind: "uups" },
    );
    await ethers.provider.send("evm_setAutomine", [false]);
    await ethers.provider.send("evm_setIntervalMining", [200]);

    await upgradeCouponDistributor({ connection, deploymentFile });

    const written = await readDeployment(deploymentFile);
    expect(written.couponDistributor.implementation).to.equal(implementation);
  });
});
