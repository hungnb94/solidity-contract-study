import { expect } from "chai";
import { network } from "hardhat";

import { approveInvestor, revokeClaim } from "../scripts/lib/kyc.js";
import { deployTrexSuite } from "../scripts/lib/trex.js";

describe("ERC-3643 bond token", () => {
  let connection, ethers;

  before(async () => {
    connection = await network.create();
    ethers = connection.ethers;
  });

  after(() => connection.close());

  async function fixture() {
    const [owner, agent, claimSigner, alice, bob] = await ethers.getSigners();
    const suite = await deployTrexSuite({
      ethers,
      owner,
      claimSignerAddress: claimSigner.address,
      agentAddresses: [agent.address],
      moduleAddresses: [],
    });
    await suite.token.connect(agent).unpause();
    const approve = (investor) =>
      approveInvestor({ ethers, ...suite, owner, agent, claimSigner, investor });
    return { ...suite, owner, agent, alice, bob, approve };
  }

  const load = () => connection.networkHelpers.loadFixture(fixture);

  it("T1: mints to a verified wallet", async () => {
    const { token, agent, alice, approve } = await load();
    await approve(alice);

    await token.connect(agent).mint(alice.address, 100n);

    expect(await token.balanceOf(alice.address)).to.equal(100n);
  });

  it("refuses to mint to an unverified wallet", async () => {
    const { token, agent, alice } = await load();

    await expect(token.connect(agent).mint(alice.address, 100n)).to.be.revertedWith(
      "Identity is not verified.",
    );
  });

  it("T2: refuses a transfer to an unverified wallet", async () => {
    const { token, agent, alice, bob, approve } = await load();
    await approve(alice);
    await token.connect(agent).mint(alice.address, 100n);

    await expect(token.connect(alice).transfer(bob.address, 40n)).to.be.revertedWith(
      "Transfer not possible",
    );
  });

  it("T3: refuses a transfer to a wallet whose claim was revoked", async () => {
    const { token, identityRegistry, claimIssuer, owner, agent, alice, bob, approve } =
      await load();
    await approve(alice);
    const { signature } = await approve(bob);
    await token.connect(agent).mint(alice.address, 100n);

    await revokeClaim({
      claimIssuer,
      identityRegistry,
      owner,
      agent,
      wallet: bob.address,
      signature,
    });

    expect(await identityRegistry.isVerified(bob.address)).to.equal(false);
    await expect(token.connect(alice).transfer(bob.address, 1n)).to.be.revertedWith(
      "Transfer not possible",
    );
  });

  it("verifies a revoked wallet again with a new claim", async () => {
    const { token, identityRegistry, claimIssuer, owner, agent, alice, bob, approve } =
      await load();
    await approve(alice);
    const first = await approve(bob);
    await token.connect(agent).mint(alice.address, 100n);
    await revokeClaim({
      claimIssuer,
      identityRegistry,
      owner,
      agent,
      wallet: bob.address,
      signature: first.signature,
    });

    const second = await approve(bob);

    expect(second.signature).to.not.equal(first.signature);
    expect(await identityRegistry.isVerified(bob.address)).to.equal(true);
    await token.connect(alice).transfer(bob.address, 1n);
    expect(await token.balanceOf(bob.address)).to.equal(1n);
  });

  it("finishes a revocation that stopped after the claim was revoked", async () => {
    const { identityRegistry, claimIssuer, owner, agent, bob, approve } = await load();
    const { signature } = await approve(bob);
    await claimIssuer.connect(owner).revokeClaimBySignature(signature);

    await revokeClaim({
      claimIssuer,
      identityRegistry,
      owner,
      agent,
      wallet: bob.address,
      signature,
    });

    expect(await identityRegistry.contains(bob.address)).to.equal(false);
  });
});
