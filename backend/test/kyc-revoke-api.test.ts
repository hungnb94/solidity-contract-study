import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { approveKyc, type TestApi, startApi } from "./support/api.js";
import { type TestChain, startChain } from "./support/chain.js";

describe("POST /investors/:wallet/kyc/revoke", () => {
  let chain: TestChain;
  let api: TestApi;

  before(async () => {
    chain = await startChain();
    api = await startApi(chain);
  });

  after(async () => {
    await api?.stop();
    await chain?.stop();
  });

  const post = (wallet: string, action: "approve" | "revoke") =>
    api.request("POST", `/investors/${wallet}/kyc/${action}`);
  const isVerified = (wallet: string) => chain.contracts().identityRegistry.isVerified(wallet);

  it("revokes the claim, and a new approval uses a new one", async () => {
    const investor = chain.wallet("alice");
    await approveKyc(api, investor);
    const original = (await post(investor.address, "approve")).body.call;

    const revoked = await post(investor.address, "revoke");

    assert.equal(revoked.status, 200);
    assert.equal(revoked.body.verified, false);
    assert.equal(revoked.body.transaction.status, "MINED");
    assert.equal(await isVerified(investor.address), false);
    assert.equal((await post(investor.address, "revoke")).status, 409);

    const approved = await post(investor.address, "approve");
    assert.notEqual(approved.body.call.data, original.data);
    const { to, data } = approved.body.call;
    await (await investor.sendTransaction({ to, data })).wait();

    assert.equal(await isVerified(investor.address), true);
  });

  async function claimOf(wallet: string) {
    const { to, data } = (await post(wallet, "approve")).body.call;
    const { interface: abi } = chain.contracts().identityAt(to);
    return { to, abi, args: abi.decodeFunctionData("addClaim", data).toArray() };
  }

  // The revocation list is keyed by the signature bytes, and ecrecover accepts v as 0/1 too.
  it("keeps a revoked wallet unverified when it adds its claim re-encoded", async () => {
    const investor = chain.wallet("carol");
    await approveKyc(api, investor);
    const { to, abi, args } = await claimOf(investor.address);
    await post(investor.address, "revoke");
    const signature: string = args[3];
    args[3] = signature.slice(0, -2) + (signature.endsWith("1b") ? "00" : "01");

    const data = abi.encodeFunctionData("addClaim", args);
    await (await investor.sendTransaction({ to, data })).wait();

    assert.equal(await isVerified(investor.address), false);
    const { token } = chain.contracts(chain.wallet("agent"));
    await assert.rejects(token.mint.staticCall(investor.address, 1n), /Identity is not verified/);
  });

  it("finishes a revocation that stopped after the claim was revoked", async () => {
    const investor = chain.wallet("dave");
    await approveKyc(api, investor);
    const { args } = await claimOf(investor.address);
    const { claimIssuer, identityRegistry } = chain.contracts(chain.wallet("owner"));
    await (await claimIssuer.revokeClaimBySignature(args[3])).wait();

    const { status, body } = await post(investor.address, "revoke");

    assert.equal(status, 200);
    assert.equal(body.transaction.status, "MINED");
    assert.equal(await identityRegistry.contains(investor.address), false);
  });

  it("answers 409 for an investor who never had a claim", async () => {
    const wallet = chain.wallet("bob").address;
    await api.request("POST", "/investors", { body: { wallet, country: 704 } });

    const { status, body } = await post(wallet, "revoke");

    assert.equal(status, 409);
    assert.equal(body.error.code, "NO_ACTIVE_CLAIM");
  });

  it("answers 404 for an unknown investor", async () => {
    const { status } = await post(chain.wallet("claimSigner").address, "revoke");

    assert.equal(status, 404);
  });
});
