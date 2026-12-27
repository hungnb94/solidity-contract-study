import { upgrades as upgradesFor } from "@openzeppelin/hardhat-upgrades";
import { expect } from "chai";
import hre, { network } from "hardhat";

import { approveInvestor, revokeClaim } from "../scripts/lib/kyc.js";
import { deployTrexSuite } from "../scripts/lib/trex.js";

const PER_BOND = 5_000_000n;
const FUNDS = 1_000_000_000_000n;

describe("CouponDistributor", () => {
  let connection, ethers, upgrades;

  before(async () => {
    connection = await network.create();
    ethers = connection.ethers;
    upgrades = await upgradesFor(hre, connection);
  });

  after(() => connection.close());

  async function fixture() {
    const [owner, agent, claimSigner, alice, bob] = await ethers.getSigners();
    const history = await ethers.deployContract("BalanceHistoryModule");
    const suite = await deployTrexSuite({
      ethers,
      owner,
      claimSignerAddress: claimSigner.address,
      agentAddresses: [agent.address],
      moduleAddresses: [await history.getAddress()],
    });
    await suite.token.connect(agent).unpause();
    const approve = (investor) =>
      approveInvestor({ ethers, ...suite, owner, agent, claimSigner, investor });
    await approve(alice);
    const bobClaim = await approve(bob);
    await suite.token.connect(agent).mint(alice.address, 60n);
    await suite.token.connect(agent).mint(bob.address, 40n);

    const usd = await ethers.deployContract("MockUSD");
    const distributor = await upgrades.deployProxy(
      await ethers.getContractFactory("CouponDistributor"),
      [await usd.getAddress(), await history.getAddress(), await suite.token.getAddress()],
      { kind: "uups" },
    );
    await distributor.waitForDeployment();
    await usd.mint(owner.address, FUNDS);
    await usd.approve(await distributor.getAddress(), FUNDS);

    const held = async () => usd.balanceOf(await distributor.getAddress());
    return { ...suite, usd, distributor, owner, agent, alice, bob, bobClaim, approve, held };
  }

  async function declared() {
    const context = await fixture();
    const recordBlock = await ethers.provider.getBlockNumber();
    await context.distributor.declareCoupon(recordBlock, PER_BOND);
    return { ...context, recordBlock };
  }

  const load = (setup) => connection.networkHelpers.loadFixture(setup);

  it("funds the whole coupon when it is declared", async () => {
    const { distributor, held } = await load(fixture);
    const recordBlock = await ethers.provider.getBlockNumber();

    await expect(distributor.declareCoupon(recordBlock, PER_BOND))
      .to.emit(distributor, "CouponDeclared")
      .withArgs(0n, recordBlock, PER_BOND, 100n * PER_BOND);

    expect(await distributor.couponCount()).to.equal(1n);
    expect(await held()).to.equal(100n * PER_BOND);
  });

  it("T7: pays by the balance at the record block after a sale", async () => {
    const { token, usd, distributor, alice, bob } = await load(declared);
    await token.connect(alice).transfer(bob.address, 60n);

    await distributor.connect(alice).claim(0);
    await distributor.connect(bob).claim(0);

    expect(await usd.balanceOf(alice.address)).to.equal(60n * PER_BOND);
    expect(await usd.balanceOf(bob.address)).to.equal(40n * PER_BOND);
  });

  it("T8: refuses a second claim", async () => {
    const { distributor, alice } = await load(declared);
    await distributor.connect(alice).claim(0);

    await expect(distributor.connect(alice).claim(0))
      .to.be.revertedWithCustomError(distributor, "AlreadyClaimed")
      .withArgs(0n, alice.address);
  });

  it("always holds enough for the claims that are left", async () => {
    const { distributor, alice, bob, held } = await load(declared);

    await distributor.connect(alice).claim(0);
    expect(await held()).to.equal(40n * PER_BOND);

    await distributor.connect(bob).claim(0);
    expect(await held()).to.equal(0n);
  });

  it("pays a revoked wallet only after its KYC is granted again", async () => {
    const { distributor, usd, claimIssuer, identityRegistry, owner, agent, bob, bobClaim, approve } =
      await load(declared);
    await revokeClaim({
      claimIssuer,
      identityRegistry,
      owner,
      agent,
      wallet: bob.address,
      signature: bobClaim.signature,
    });

    await expect(distributor.connect(bob).claim(0))
      .to.be.revertedWithCustomError(distributor, "WalletNotVerified")
      .withArgs(bob.address);
    expect(await distributor.claimed(0, bob.address)).to.equal(false);

    await approve(bob);
    await distributor.connect(bob).claim(0);

    expect(await usd.balanceOf(bob.address)).to.equal(40n * PER_BOND);
  });

  // The revocation list is keyed by the signature bytes, and ecrecover accepts v as 0/1 too.
  const reencode = (signature) =>
    signature.slice(0, -2) + (signature.endsWith("1b") ? "00" : "01");

  it("keeps a revoked wallet unverified when it adds its claim re-encoded", async () => {
    const context = await load(declared);
    const { distributor, token, claimIssuer, identityRegistry, owner, agent } = context;
    const { alice, bob, bobClaim } = context;
    const issuer = await claimIssuer.getAddress();
    const claimId = ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(["address", "uint256"], [issuer, 1n]),
    );
    const [, , , , data] = await bobClaim.identity.getClaim(claimId);
    await revokeClaim({
      claimIssuer,
      identityRegistry,
      owner,
      agent,
      wallet: bob.address,
      signature: bobClaim.signature,
    });

    await bobClaim.identity
      .connect(bob)
      .addClaim(1n, 1, issuer, reencode(bobClaim.signature), data, "");

    expect(await identityRegistry.isVerified(bob.address)).to.equal(false);
    await expect(token.connect(alice).transfer(bob.address, 1n)).to.be.revertedWith(
      "Transfer not possible",
    );
    await expect(distributor.connect(bob).claim(0))
      .to.be.revertedWithCustomError(distributor, "WalletNotVerified")
      .withArgs(bob.address);
  });

  it("T9: rejects the current block and future blocks", async () => {
    const { distributor } = await load(fixture);
    const head = await ethers.provider.getBlockNumber();

    for (const recordBlock of [head + 1, head + 100]) {
      await expect(
        distributor.declareCoupon(recordBlock, PER_BOND),
      ).to.be.revertedWithCustomError(distributor, "RecordBlockNotPast");
    }
  });

  it("T9: declares nothing without enough allowance or mUSD", async () => {
    const { distributor, usd, owner, alice } = await load(fixture);
    const recordBlock = await ethers.provider.getBlockNumber();
    const address = await distributor.getAddress();

    await usd.approve(address, 100n * PER_BOND - 1n);
    await expect(distributor.declareCoupon(recordBlock, PER_BOND)).to.be.revertedWith(
      "ERC20: insufficient allowance",
    );

    await usd.approve(address, FUNDS);
    await usd.transfer(alice.address, await usd.balanceOf(owner.address));
    await expect(distributor.declareCoupon(recordBlock, PER_BOND)).to.be.revertedWith(
      "ERC20: transfer amount exceeds balance",
    );

    expect(await distributor.couponCount()).to.equal(0n);
    expect(await distributor.recordBlockUsed(recordBlock)).to.equal(false);
  });

  it("uses a record block for one coupon only", async () => {
    const { distributor, recordBlock } = await load(declared);

    await expect(distributor.declareCoupon(recordBlock, PER_BOND))
      .to.be.revertedWithCustomError(distributor, "RecordBlockAlreadyUsed")
      .withArgs(recordBlock);
  });

  it("rejects a zero amount and a block without bonds", async () => {
    const { distributor } = await load(fixture);
    const head = await ethers.provider.getBlockNumber();

    await expect(distributor.declareCoupon(head, 0n)).to.be.revertedWithCustomError(
      distributor,
      "AmountIsZero",
    );
    await expect(distributor.declareCoupon(0, PER_BOND)).to.be.revertedWithCustomError(
      distributor,
      "NoBondsAtRecordBlock",
    );
  });

  it("lets only the owner declare", async () => {
    const { distributor, alice } = await load(fixture);
    const head = await ethers.provider.getBlockNumber();

    await expect(
      distributor.connect(alice).declareCoupon(head, PER_BOND),
    ).to.be.revertedWith("Ownable: caller is not the owner");
  });

  it("rejects unknown coupons and wallets without bonds", async () => {
    const { distributor, agent, approve } = await load(declared);
    await approve(agent);

    await expect(distributor.connect(agent).claim(1)).to.be.revertedWithCustomError(
      distributor,
      "CouponNotFound",
    );
    await expect(distributor.connect(agent).claim(0)).to.be.revertedWithCustomError(
      distributor,
      "NothingToClaim",
    );
  });
});
