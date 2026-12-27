import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";

import { type TestApi, startApi } from "./support/api.js";
import { type TestChain, startChain } from "./support/chain.js";

describe("POST /investors/:wallet/kyc/approve", () => {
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

  const approve = (wallet: string, apiKey?: string | null) =>
    api.request("POST", `/investors/${wallet}/kyc/approve`, { apiKey });

  it("returns calldata that verifies the investor once they send it", async () => {
    const investor = chain.wallet("alice");
    await api.request("POST", "/investors", { body: { wallet: investor.address, country: 704 } });

    const first = await approve(investor.address);
    const again = await approve(investor.address);

    assert.equal(first.status, 200);
    assert.equal(first.body.call.to, first.body.identity);
    assert.equal(first.body.call.value, "0");
    assert.deepEqual(again.body, first.body);
    const { identityRegistry } = chain.contracts();
    assert.equal(await identityRegistry.isVerified(investor.address), false);

    const { to, data } = first.body.call;
    await (await investor.sendTransaction({ to, data })).wait();

    assert.equal(await identityRegistry.isVerified(investor.address), true);
  });

  it("stores no private key", () => {
    const database = new DatabaseSync(api.databasePath, { readOnly: true });
    try {
      const tables = database
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all();
      const content = JSON.stringify(
        tables.map(({ name }) => database.prepare(`SELECT * FROM "${name}"`).all()),
      ).toLowerCase();

      for (const account of ["owner", "agent", "claimSigner", "alice"] as const) {
        const key = chain.wallet(account).privateKey.slice(2).toLowerCase();
        assert.ok(!content.includes(key), account);
      }
    } finally {
      database.close();
    }
  });

  it("answers 404 for an unknown investor", async () => {
    const { status } = await approve(chain.wallet("bob").address);

    assert.equal(status, 404);
  });

  it("answers 401 without an API key and 400 for a bad address", async () => {
    assert.equal((await approve(chain.wallet("alice").address, null)).status, 401);
    assert.equal((await approve("0x1234")).status, 400);
  });
});
