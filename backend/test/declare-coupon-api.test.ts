import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { approveKyc, startApi, type TestApi } from "./support/api.js";
import { mintBonds, startChain, type TestChain } from "./support/chain.js";

describe("POST /coupons", () => {
  let chain: TestChain;
  let api: TestApi;
  let recordBlock: number;

  before(async () => {
    chain = await startChain();
    api = await startApi(chain);
    await approveKyc(api, chain.wallet("alice"));
    await mintBonds(chain, chain.wallet("alice").address, 100n);
    recordBlock = await chain.provider.getBlockNumber();
    await chain.provider.send("evm_mine", []);
  });

  after(async () => {
    await api?.stop();
    await chain?.stop();
  });

  const declare = (body: unknown, apiKey?: string | null) =>
    api.request("POST", "/coupons", { body, apiKey });

  it("funds and declares a coupon", async () => {
    const { status, body } = await declare({ recordBlock, amountPerBond: "5000000" });

    assert.equal(status, 201);
    const { transaction, ...coupon } = body;
    assert.deepEqual(coupon, {
      id: 0,
      recordBlock,
      amountPerBond: "5000000",
      totalAmount: "500000000",
    });
    assert.equal(transaction.status, "MINED");
    const { mockUSD } = chain.contracts();
    assert.equal(
      await mockUSD.balanceOf(chain.deployment.contracts.couponDistributor),
      500_000_000n,
    );
  });

  it("answers 400 for the current block or a future one", async () => {
    const head = await chain.provider.getBlockNumber();

    for (const block of [head, head + 100]) {
      const { status } = await declare({ recordBlock: block, amountPerBond: "1" });

      assert.equal(status, 400);
    }
  });

  it("answers 422 for a record block already used, without paying again", async () => {
    const { status, body } = await declare({ recordBlock, amountPerBond: "5000000" });

    assert.equal(status, 422);
    assert.equal(body.error.details.name, "RecordBlockAlreadyUsed");
    assert.equal(await chain.contracts().couponDistributor.couponCount(), 1n);
  });

  it("answers 422 when the owner has not enough mUSD", async () => {
    const { status, body } = await declare({
      recordBlock: recordBlock + 1,
      amountPerBond: "100000000000",
    });

    assert.equal(status, 422);
    assert.equal(body.error.code, "CONTRACT_REVERT");
  });

  it("answers 400 for invalid input and 401 without a key", async () => {
    for (const body of [
      { recordBlock, amountPerBond: "0" },
      { recordBlock, amountPerBond: "1.5" },
      { recordBlock, amountPerBond: 5 },
      { recordBlock: -1, amountPerBond: "1" },
      { amountPerBond: "1" },
    ]) {
      assert.equal((await declare(body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await declare({ recordBlock, amountPerBond: "1" }, null)).status, 401);
  });
});
