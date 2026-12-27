import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { RpcLogSource } from "../src/chain/rpc-log-source.js";
import { Indexer } from "../src/indexer/indexer.js";
import type { LogSource } from "../src/indexer/log-source.js";
import { openDatabase } from "../src/persistence/database.js";
import { SqliteEventStore } from "../src/persistence/sqlite-event-store.js";
import { approveKyc, startApi } from "./support/api.js";
import { mintBonds, startChain, type TestChain, transferBonds } from "./support/chain.js";

describe("Indexer", () => {
  let chain: TestChain;
  const database = openDatabase(":memory:");
  const store = new SqliteEventStore(database);

  before(async () => {
    chain = await startChain();
    const api = await startApi(chain);
    try {
      await approveKyc(api, chain.wallet("alice"));
      await approveKyc(api, chain.wallet("bob"));
    } finally {
      await api.stop();
    }
  });

  after(async () => {
    await chain?.stop();
    database.close();
  });

  const createIndexer = (source: LogSource) =>
    new Indexer({
      source,
      store,
      startBlock: chain.deployment.deploymentBlock,
      confirmations: 0,
      blockRange: 2,
    });
  const rpcSource = () => new RpcLogSource(chain.provider, chain.contracts());

  async function assertMatchesChain() {
    const { token } = chain.contracts();
    const blockTag = store.cursor()!.number;
    const holders = store.holders();
    for (const account of ["alice", "bob"] as const) {
      const wallet = chain.wallet(account).address;
      const balance = holders.find((holder) => holder.wallet === wallet)?.balance ?? "0";
      assert.equal(balance, String(await token.balanceOf(wallet, { blockTag })), account);
    }
    const total = holders.reduce((sum, { balance }) => sum + BigInt(balance), 0n);
    assert.equal(total, await token.totalSupply({ blockTag }));
  }

  it("resumes after a failure and a restart without losing or repeating events", async () => {
    const alice = chain.wallet("alice");
    await mintBonds(chain, alice.address, 100n);
    await transferBonds(chain, alice, chain.wallet("bob").address, 30n);

    const source = rpcSource();
    let reads = 0;
    const failing: LogSource = {
      headBlock: () => source.headBlock(),
      blockHash: (number) => source.blockHash(number),
      read: (range) =>
        ++reads === 3 ? Promise.reject(new Error("RPC is down")) : source.read(range),
    };
    await assert.rejects(createIndexer(failing).syncOnce(), /RPC is down/);
    const interrupted = store.cursor()!.number;
    assert.ok(interrupted < (await source.headBlock()));

    await transferBonds(chain, alice, chain.wallet("bob").address, 20n);
    await createIndexer(rpcSource()).syncOnce();

    assert.equal(store.cursor()!.number, await source.headBlock());
    await assertMatchesChain();
    const events = database
      .prepare("SELECT COUNT(*) AS count FROM chain_events WHERE name = 'Transfer'")
      .get();
    assert.equal(events?.count, 3);
  });

  it("changes nothing when there is no new block", async () => {
    const before = store.holders();
    const cursor = store.cursor();

    await createIndexer(rpcSource()).syncOnce();

    assert.deepEqual(store.holders(), before);
    assert.deepEqual(store.cursor(), cursor);
  });
});
