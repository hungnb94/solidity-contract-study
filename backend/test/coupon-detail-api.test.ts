import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import { ContractFactory } from "ethers";

import { approveKyc, startApi, type TestApi, waitForHolders } from "./support/api.js";
import {
  ARTIFACTS_DIR,
  mintBonds,
  startChain,
  type TestChain,
  transferBonds,
} from "./support/chain.js";

describe("GET /coupons/:id", () => {
  let chain: TestChain;
  let api: TestApi;

  before(async () => {
    chain = await startChain();
    api = await startApi(chain);
    const alice = chain.wallet("alice");
    const bob = chain.wallet("bob");
    for (const investor of [alice, bob, chain.wallet("carol")]) await approveKyc(api, investor);
    await mintBonds(chain, alice.address, 60n);
    await mintBonds(chain, bob.address, 40n);
    const recordBlock = await chain.provider.getBlockNumber();
    await transferBonds(chain, alice, bob.address, 60n);
    const declared = await api.request("POST", "/coupons", {
      body: { recordBlock, amountPerBond: "5000000" },
    });
    assert.equal(declared.status, 201, JSON.stringify(declared.body));
  });

  after(async () => {
    await api?.stop();
    await chain?.stop();
  });

  async function getCoupon() {
    await waitForHolders(api, await chain.provider.getBlockNumber());
    return api.request("GET", "/coupons/0", { apiKey: null });
  }

  it("lists who claimed and who still can, by the balance at the record block", async () => {
    const bob = chain.wallet("bob");
    const sent = await chain.contracts(bob).couponDistributor.claim(0);
    await sent.wait();

    const { status, body } = await getCoupon();

    assert.equal(status, 200);
    const { indexedBlock, ...coupon } = body;
    assert.ok(indexedBlock > coupon.recordBlock);
    assert.deepEqual(coupon, {
      id: 0,
      recordBlock: coupon.recordBlock,
      amountPerBond: "5000000",
      totalAmount: "500000000",
      claimedAmount: "200000000",
      claimed: [{ wallet: bob.address, amount: "200000000", transactionHash: sent.hash }],
      unclaimed: [{ wallet: chain.wallet("alice").address, units: "60", amount: "300000000" }],
    });
  });

  it("shows a reassigned claim on the new wallet", async () => {
    const owner = chain.wallet("owner");
    const artifact = JSON.parse(
      readFileSync(
        join(ARTIFACTS_DIR, "contracts/CouponDistributorV2.sol/CouponDistributorV2.json"),
        "utf8",
      ),
    );
    const factory = new ContractFactory(artifact.abi, artifact.bytecode, owner);
    const implementation = await (await factory.deploy()).waitForDeployment();
    const { couponDistributor } = chain.contracts(owner);
    await (await couponDistributor.upgradeTo(await implementation.getAddress())).wait();
    const carol = chain.wallet("carol").address;
    await (
      await couponDistributor.reassignClaim(0, chain.wallet("alice").address, carol)
    ).wait();

    const { body } = await getCoupon();

    assert.deepEqual(body.unclaimed, [{ wallet: carol, units: "60", amount: "300000000" }]);
  });

  it("answers 404 for an unknown coupon and 400 for a bad id", async () => {
    assert.equal((await api.request("GET", "/coupons/99")).status, 404);
    assert.equal((await api.request("GET", "/coupons/abc")).status, 400);
  });
});
