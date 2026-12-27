import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { type TestApi, startApi } from "./support/api.js";
import { type TestChain, startChain } from "./support/chain.js";

describe("transactions API", () => {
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

  const get = (hash: string) => api.request("GET", `/transactions/${hash}`, { apiKey: null });

  it("reports a mined transaction", async () => {
    const owner = chain.wallet("owner");
    const sent = await chain.contracts(owner).mockUSD.mint(owner.address, 1n);
    const receipt = await sent.wait();

    const { status, body } = await get(sent.hash);

    assert.equal(status, 200);
    assert.deepEqual(body, {
      hash: sent.hash,
      status: "MINED",
      blockNumber: receipt.blockNumber,
      from: owner.address,
      to: chain.deployment.contracts.mockUSD,
      gasUsed: String(receipt.gasUsed),
      error: null,
    });
  });

  it("decodes why a transaction failed", async () => {
    const alice = chain.wallet("alice");
    // Sending nothing to a wallet without KYC is enough to be refused by the token.
    const call = await chain
      .contracts()
      .token.transfer.populateTransaction(chain.wallet("bob").address, 0n);
    const sent = await alice.sendTransaction({ ...call, gasLimit: 1_000_000n });
    await chain.provider.waitForTransaction(sent.hash);

    const { status, body } = await get(sent.hash);

    assert.equal(status, 200);
    assert.equal(body.status, "FAILED");
    assert.equal(body.error, "Transfer not possible");
    assert.equal(body.from, alice.address);
    assert.equal(body.to, chain.deployment.contracts.token);
  });

  it("answers 400 for a malformed hash", async () => {
    const { status, body } = await get("0x1234");

    assert.equal(status, 400);
    assert.equal(body.error.code, "INVALID_INPUT");
  });

  it("answers 404 for an unknown hash", async () => {
    const { status } = await get(`0x${"1".repeat(64)}`);

    assert.equal(status, 404);
  });
});
