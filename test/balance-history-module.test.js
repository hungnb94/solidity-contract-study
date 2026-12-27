import { expect } from "chai";
import { network } from "hardhat";

import { approveInvestor } from "../scripts/lib/kyc.js";
import { deployTrexSuite } from "../scripts/lib/trex.js";

describe("BalanceHistoryModule", () => {
  let connection, ethers;

  before(async () => {
    connection = await network.create();
    ethers = connection.ethers;
  });

  after(() => connection.close());

  async function deploy(moduleAddresses) {
    const [owner, agent, claimSigner, alice, bob, stranger] = await ethers.getSigners();
    const suite = await deployTrexSuite({
      ethers,
      owner,
      claimSignerAddress: claimSigner.address,
      agentAddresses: [agent.address],
      moduleAddresses,
    });
    await suite.token.connect(agent).unpause();
    for (const investor of [alice, bob]) {
      await approveInvestor({ ethers, ...suite, owner, agent, claimSigner, investor });
    }
    return { ...suite, owner, agent, alice, bob, stranger };
  }

  async function withModule() {
    const history = await ethers.deployContract("BalanceHistoryModule");
    const context = await deploy([await history.getAddress()]);
    const complianceAddress = await context.compliance.getAddress();
    const balanceAt = (wallet, block) =>
      history.balanceOfAt(complianceAddress, wallet.address, block);
    const supplyAt = (block) => history.totalSupplyAt(complianceAddress, block);
    return { ...context, history, balanceAt, supplyAt };
  }

  async function withoutModule() {
    return deploy([]);
  }

  const load = (fixture) => connection.networkHelpers.loadFixture(fixture);
  const blockOf = async (transaction) => (await (await transaction).wait()).blockNumber;

  it("T4: returns past balances and supply after mint, transfer and burn", async () => {
    const { token, agent, alice, bob, balanceAt, supplyAt } = await load(withModule);

    const minted = await blockOf(token.connect(agent).mint(alice.address, 100n));
    const transferred = await blockOf(token.connect(alice).transfer(bob.address, 30n));
    const burned = await blockOf(token.connect(agent).burn(bob.address, 10n));
    await connection.networkHelpers.mine();

    expect(await balanceAt(alice, minted - 1)).to.equal(0n);
    expect(await balanceAt(alice, minted)).to.equal(100n);
    expect(await supplyAt(minted)).to.equal(100n);
    expect(await balanceAt(alice, transferred)).to.equal(70n);
    expect(await balanceAt(bob, transferred)).to.equal(30n);
    expect(await supplyAt(transferred)).to.equal(100n);
    expect(await balanceAt(bob, burned)).to.equal(20n);
    expect(await supplyAt(burned)).to.equal(90n);
  });

  it("keeps the balance when a wallet transfers to itself", async () => {
    const { token, agent, alice, balanceAt, supplyAt } = await load(withModule);
    await token.connect(agent).mint(alice.address, 100n);

    const transferred = await blockOf(token.connect(alice).transfer(alice.address, 40n));
    await connection.networkHelpers.mine();

    expect(await balanceAt(alice, transferred)).to.equal(100n);
    expect(await supplyAt(transferred)).to.equal(100n);
  });

  it("rejects a block that is not mined yet", async () => {
    const { alice, balanceAt } = await load(withModule);
    const head = await ethers.provider.getBlockNumber();

    await expect(balanceAt(alice, head + 1)).to.be.revertedWith(
      "Checkpoints: block not yet mined",
    );
  });

  it("T5: rejects writes from an address that is not the bound compliance", async () => {
    const { history, alice, bob, stranger } = await load(withModule);
    const module = history.connect(stranger);

    for (const write of [
      () => module.moduleTransferAction(alice.address, bob.address, 1n),
      () => module.moduleMintAction(alice.address, 1n),
      () => module.moduleBurnAction(alice.address, 1n),
    ]) {
      await expect(write()).to.be.revertedWith("only bound compliance can call");
    }
  });

  it("cannot be bound after bonds have been minted", async () => {
    const { token, compliance, agent, alice } = await load(withoutModule);
    await token.connect(agent).mint(alice.address, 1n);
    const history = await ethers.deployContract("BalanceHistoryModule");

    await expect(compliance.addModule(await history.getAddress())).to.be.revertedWith(
      "compliance is not suitable for binding to the module",
    );
  });
});
