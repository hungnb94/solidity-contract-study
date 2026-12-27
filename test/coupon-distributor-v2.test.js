import { upgrades as upgradesFor } from "@openzeppelin/hardhat-upgrades";
import { expect } from "chai";
import hre, { network } from "hardhat";

import { approveInvestor } from "../scripts/lib/kyc.js";
import { deployTrexSuite } from "../scripts/lib/trex.js";

const PER_BOND = 5_000_000n;
const FUNDS = 1_000_000_000n;

describe("CouponDistributorV2", () => {
  let connection, ethers, upgrades;

  before(async () => {
    connection = await network.create();
    ethers = connection.ethers;
    upgrades = await upgradesFor(hre, connection);
  });

  after(() => connection.close());

  async function fixture() {
    const [owner, agent, claimSigner, alice, bob, newWallet, stranger] =
      await ethers.getSigners();
    const history = await ethers.deployContract("BalanceHistoryModule");
    const suite = await deployTrexSuite({
      ethers,
      owner,
      claimSignerAddress: claimSigner.address,
      agentAddresses: [agent.address],
      moduleAddresses: [await history.getAddress()],
    });
    await suite.token.connect(agent).unpause();
    for (const investor of [alice, bob, newWallet]) {
      await approveInvestor({ ethers, ...suite, owner, agent, claimSigner, investor });
    }
    await suite.token.connect(agent).mint(alice.address, 60n);
    await suite.token.connect(agent).mint(bob.address, 40n);

    const usd = await ethers.deployContract("MockUSD");
    const v1 = await upgrades.deployProxy(
      await ethers.getContractFactory("CouponDistributor"),
      [await usd.getAddress(), await history.getAddress(), await suite.token.getAddress()],
      { kind: "uups" },
    );
    await v1.waitForDeployment();
    await usd.mint(owner.address, FUNDS);
    await usd.approve(await v1.getAddress(), FUNDS);
    const recordBlock = await ethers.provider.getBlockNumber();
    await v1.declareCoupon(recordBlock, PER_BOND);

    const held = async () => usd.balanceOf(await v1.getAddress());
    return { usd, v1, alice, bob, newWallet, stranger, recordBlock, held };
  }

  async function upgraded() {
    const context = await fixture();
    const distributor = await upgrades.upgradeProxy(
      await context.v1.getAddress(),
      await ethers.getContractFactory("CouponDistributorV2"),
      { kind: "uups" },
    );
    await distributor.waitForDeployment();
    return { ...context, distributor };
  }

  const load = (setup) => connection.networkHelpers.loadFixture(setup);

  it("T10: keeps coupons and claims across the upgrade", async () => {
    const { v1, alice, bob, recordBlock } = await load(fixture);
    await v1.connect(alice).claim(0);
    const address = await v1.getAddress();

    const distributor = await upgrades.upgradeProxy(
      address,
      await ethers.getContractFactory("CouponDistributorV2"),
      { kind: "uups" },
    );
    await distributor.waitForDeployment();

    expect(await distributor.getAddress()).to.equal(address);
    expect(await distributor.version()).to.equal(2n);
    expect(await distributor.couponCount()).to.equal(1n);
    expect((await distributor.couponAt(0)).recordBlock).to.equal(BigInt(recordBlock));
    expect(await distributor.claimed(0, alice.address)).to.equal(true);
    expect(await distributor.claimed(0, bob.address)).to.equal(false);
  });

  it("T11: refuses an upgrade by anyone but the owner", async () => {
    const { v1, stranger } = await load(fixture);
    const implementation = await ethers.deployContract("CouponDistributorV2");

    await expect(
      v1.connect(stranger).upgradeTo(await implementation.getAddress()),
    ).to.be.revertedWith("Ownable: caller is not the owner");
  });

  it("moves an unclaimed coupon to the new wallet exactly once", async () => {
    const { distributor, usd, alice, newWallet, held } = await load(upgraded);

    await expect(distributor.reassignClaim(0, alice.address, newWallet.address))
      .to.emit(distributor, "ClaimReassigned")
      .withArgs(0n, alice.address, newWallet.address, 60n);
    await expect(
      distributor.reassignClaim(0, alice.address, newWallet.address),
    ).to.be.revertedWithCustomError(distributor, "AlreadyClaimed");
    await expect(distributor.connect(alice).claim(0)).to.be.revertedWithCustomError(
      distributor,
      "AlreadyClaimed",
    );
    await distributor.connect(newWallet).claim(0);

    expect(await usd.balanceOf(newWallet.address)).to.equal(60n * PER_BOND);
    expect(await held()).to.equal(40n * PER_BOND);
  });

  it("does not raise the total to pay when the new wallet holds bonds too", async () => {
    const { distributor, usd, alice, bob, held } = await load(upgraded);

    await distributor.reassignClaim(0, alice.address, bob.address);
    await distributor.connect(bob).claim(0);

    expect(await usd.balanceOf(bob.address)).to.equal(100n * PER_BOND);
    expect(await held()).to.equal(0n);
  });

  it("can move an already reassigned coupon again", async () => {
    const { distributor, alice, bob, newWallet } = await load(upgraded);
    await distributor.reassignClaim(0, alice.address, newWallet.address);

    await distributor.reassignClaim(0, newWallet.address, bob.address);

    expect(await distributor.reassignedUnits(0, newWallet.address)).to.equal(0n);
    expect(await distributor.entitledUnits(0, bob.address)).to.equal(100n);
  });

  it("rejects invalid reassignments", async () => {
    const { distributor, alice, bob, newWallet, stranger } = await load(upgraded);
    const reassign = (from, to) => distributor.reassignClaim(0, from, to);

    await expect(
      distributor.connect(stranger).reassignClaim(0, alice.address, newWallet.address),
    ).to.be.revertedWith("Ownable: caller is not the owner");
    for (const [from, to] of [
      [alice.address, alice.address],
      [ethers.ZeroAddress, newWallet.address],
      [alice.address, ethers.ZeroAddress],
    ]) {
      await expect(reassign(from, to)).to.be.revertedWithCustomError(
        distributor,
        "InvalidReassignment",
      );
    }
    await expect(reassign(alice.address, stranger.address)).to.be.revertedWithCustomError(
      distributor,
      "WalletNotVerified",
    );
    await expect(reassign(stranger.address, newWallet.address)).to.be.revertedWithCustomError(
      distributor,
      "NothingToClaim",
    );
    await distributor.connect(bob).claim(0);
    await expect(reassign(alice.address, bob.address)).to.be.revertedWithCustomError(
      distributor,
      "AlreadyClaimed",
    );
  });
});
