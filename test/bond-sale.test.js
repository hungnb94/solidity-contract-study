import { expect } from "chai";
import { network } from "hardhat";

import { approveInvestor } from "../scripts/lib/kyc.js";
import { deployTrexSuite } from "../scripts/lib/trex.js";

const PRICE = 100_000_000n;
const MAX_SUPPLY = 1_000n;
const FUNDS = 200_000_000_000n;

describe("BondSale", () => {
  let connection, ethers;

  before(async () => {
    connection = await network.create();
    ethers = connection.ethers;
  });

  after(() => connection.close());

  async function fixture() {
    const [owner, agent, claimSigner, alice, bob, treasury] = await ethers.getSigners();
    const suite = await deployTrexSuite({
      ethers,
      owner,
      claimSignerAddress: claimSigner.address,
      agentAddresses: [agent.address, owner.address],
      moduleAddresses: [],
    });
    await suite.token.unpause();
    await approveInvestor({ ethers, ...suite, owner, agent, claimSigner, investor: alice });

    const usd = await ethers.deployContract("MockUSD");
    const sale = await ethers.deployContract("BondSale", [
      await suite.token.getAddress(),
      await usd.getAddress(),
      treasury.address,
      PRICE,
      MAX_SUPPLY,
    ]);
    await suite.token.addAgent(await sale.getAddress());
    for (const buyer of [alice, bob]) {
      await usd.mint(buyer.address, FUNDS);
      await usd.connect(buyer).approve(await sale.getAddress(), FUNDS);
    }
    return { ...suite, usd, sale, alice, bob, treasury };
  }

  const load = () => connection.networkHelpers.loadFixture(fixture);

  it("takes payment and mints bonds in one transaction", async () => {
    const { token, usd, sale, alice, treasury } = await load();

    await expect(sale.connect(alice).buy(100n))
      .to.emit(sale, "BondPurchased")
      .withArgs(alice.address, 100n, 100n * PRICE);

    expect(await token.balanceOf(alice.address)).to.equal(100n);
    expect(await usd.balanceOf(treasury.address)).to.equal(100n * PRICE);
    expect(await usd.balanceOf(alice.address)).to.equal(FUNDS - 100n * PRICE);
    expect(await sale.remaining()).to.equal(MAX_SUPPLY - 100n);
  });

  it("T6: keeps the money of a buyer without KYC", async () => {
    const { usd, sale, bob, treasury } = await load();

    await expect(sale.connect(bob).buy(1n)).to.be.revertedWith("Identity is not verified.");

    expect(await usd.balanceOf(bob.address)).to.equal(FUNDS);
    expect(await usd.balanceOf(treasury.address)).to.equal(0n);
  });

  it("T6: keeps the money when the offering limit is exceeded", async () => {
    const { usd, sale, alice } = await load();

    await expect(sale.connect(alice).buy(MAX_SUPPLY + 1n))
      .to.be.revertedWithCustomError(sale, "OfferingLimitExceeded")
      .withArgs(MAX_SUPPLY + 1n, MAX_SUPPLY);

    expect(await usd.balanceOf(alice.address)).to.equal(FUNDS);
  });

  it("rejects a zero quantity", async () => {
    const { sale, alice } = await load();

    await expect(sale.connect(alice).buy(0n)).to.be.revertedWithCustomError(
      sale,
      "QuantityIsZero",
    );
  });

  it("mints nothing without enough allowance", async () => {
    const { token, usd, sale, alice } = await load();
    await usd.connect(alice).approve(await sale.getAddress(), PRICE - 1n);

    await expect(sale.connect(alice).buy(1n)).to.be.revertedWith("ERC20: insufficient allowance");

    expect(await token.balanceOf(alice.address)).to.equal(0n);
  });
});
