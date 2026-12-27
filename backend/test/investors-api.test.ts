import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ZeroAddress } from "ethers";

import { type TestApi, startApi } from "./support/api.js";
import { type TestChain, startChain } from "./support/chain.js";

describe("POST /investors", () => {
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

  const create = (body: unknown, apiKey?: string | null) =>
    api.request("POST", "/investors", { body, apiKey });

  it("creates the identity once and answers 200 afterwards", async () => {
    const wallet = chain.wallet("alice").address;

    const first = await create({ wallet: wallet.toLowerCase(), country: 704 });
    const second = await create({ wallet, country: 840 });

    const identity = await chain.contracts().idFactory.getIdentity(wallet);
    assert.notEqual(identity, ZeroAddress);
    assert.equal(first.status, 201);
    assert.equal(first.body.wallet, wallet);
    assert.equal(first.body.identity, identity);
    assert.equal(first.body.transaction.status, "MINED");
    assert.equal(second.status, 200);
    assert.deepEqual(second.body, { wallet, identity, country: 704, transaction: null });
  });

  it("creates one identity for concurrent requests", async () => {
    const wallet = chain.wallet("bob").address;

    const responses = await Promise.all([
      create({ wallet, country: 704 }),
      create({ wallet, country: 704 }),
    ]);

    assert.deepEqual(responses.map(({ status }) => status).sort(), [200, 201]);
  });

  it("answers 401 without a valid API key", async () => {
    for (const apiKey of [null, "wrong-key"]) {
      const { status } = await create(
        { wallet: chain.wallet("alice").address, country: 704 },
        apiKey,
      );

      assert.equal(status, 401);
    }
  });

  it("answers 400 for invalid input", async () => {
    const wallet = chain.wallet("alice").address;

    for (const body of [
      { wallet: "0x1234", country: 704 },
      { wallet: ZeroAddress, country: 704 },
      { wallet: ZeroAddress.slice(2), country: 704 },
      { wallet, country: 0 },
      { wallet, country: 1000 },
      { wallet, country: "704" },
      { wallet },
      {},
    ]) {
      const { status } = await create(body);

      assert.equal(status, 400, JSON.stringify(body));
    }
  });

  it("refuses a body that carries a private key", async () => {
    const investor = chain.wallet("alice");

    const { status, body } = await create({
      wallet: investor.address,
      country: 704,
      privateKey: investor.privateKey,
    });

    assert.equal(status, 400);
    assert.ok(!JSON.stringify(body).includes(investor.privateKey));
  });
});
