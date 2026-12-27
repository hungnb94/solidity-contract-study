import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";

import { ZeroAddress } from "ethers";

import { RpcLogSource } from "../src/chain/rpc-log-source.js";
import { Indexer } from "../src/indexer/indexer.js";
import type { BlockRange, ChainEvent, LogSource } from "../src/indexer/log-source.js";
import { openDatabase } from "../src/persistence/database.js";
import { SqliteEventStore } from "../src/persistence/sqlite-event-store.js";
import { approveKyc, startApi } from "./support/api.js";
import { mintBonds, startChain, transferBonds } from "./support/chain.js";

const ALICE = "0x1111111111111111111111111111111111111111";
const BOB = "0x2222222222222222222222222222222222222222";

interface FakeBlock {
  hash: string;
  transfer?: [from: string, to: string, value: string];
}

class FakeSource implements LogSource {
  constructor(public blocks: FakeBlock[]) {}

  headBlock() {
    return Promise.resolve(this.blocks.length - 1);
  }

  blockHash(number: number) {
    return Promise.resolve(this.blocks[number]?.hash ?? null);
  }

  read({ from, to }: BlockRange) {
    const events: ChainEvent[] = [];
    const blocks = [];
    for (let number = from; number <= to; number++) {
      const { hash, transfer } = this.blocks[number];
      if (transfer) {
        const [sender, receiver, value] = transfer;
        events.push({
          transactionHash: `${hash}-tx`,
          logIndex: 0,
          blockNumber: number,
          contract: "0xtoken",
          name: "Transfer",
          args: { from: sender, to: receiver, value },
        });
      }
      if (transfer || number === to) blocks.push({ number, hash });
    }
    return Promise.resolve({ events, blocks });
  }
}

function openStore(t: TestContext) {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  return new SqliteEventStore(database);
}

const createIndexer = (source: LogSource, store: SqliteEventStore, startBlock = 0) =>
  new Indexer({ source, store, startBlock, confirmations: 0, blockRange: 1 });

const original: FakeBlock[] = [
  { hash: "0xa0" },
  { hash: "0xa1", transfer: [ZeroAddress, ALICE, "100"] },
  { hash: "0xa2" },
  { hash: "0xa3", transfer: [ALICE, BOB, "10"] },
  { hash: "0xa4", transfer: [ALICE, BOB, "10"] },
  { hash: "0xa5", transfer: [ALICE, BOB, "10"] },
];
const forkAt = (number: number, ...blocks: FakeBlock[]) => [...original.slice(0, number), ...blocks];

describe("Indexer after a reorg", () => {
  async function indexThenReplace(t: TestContext, replacement: FakeBlock[]) {
    const store = openStore(t);
    const source = new FakeSource(original);
    await createIndexer(source, store).syncOnce();
    source.blocks = replacement;
    await createIndexer(source, store).syncOnce();
    return store;
  }

  it("goes back several blocks to the last common one", async (t) => {
    const store = await indexThenReplace(
      t,
      forkAt(
        3,
        { hash: "0xb3", transfer: [ALICE, BOB, "1"] },
        { hash: "0xb4" },
        { hash: "0xb5" },
        { hash: "0xb6" },
      ),
    );

    assert.deepEqual(store.holders(), [
      { wallet: ALICE, balance: "99" },
      { wallet: BOB, balance: "1" },
    ]);
    assert.deepEqual(store.cursor(), { number: 6, hash: "0xb6" });
  });

  it("handles a chain that became shorter", async (t) => {
    const store = await indexThenReplace(t, forkAt(3));

    assert.deepEqual(store.holders(), [{ wallet: ALICE, balance: "100" }]);
    assert.deepEqual(store.cursor(), { number: 2, hash: "0xa2" });
  });

  it("starts over when no stored block is left", async (t) => {
    const store = await indexThenReplace(t, [
      { hash: "0xc0" },
      { hash: "0xc1", transfer: [ZeroAddress, BOB, "7"] },
    ]);

    assert.deepEqual(store.holders(), [{ wallet: BOB, balance: "7" }]);
    assert.deepEqual(store.cursor(), { number: 1, hash: "0xc1" });
  });

  it("matches the chain after evm_revert", async (t) => {
    const chain = await startChain();
    t.after(() => chain.stop());
    const api = await startApi(chain);
    try {
      await approveKyc(api, chain.wallet("alice"));
      await approveKyc(api, chain.wallet("bob"));
    } finally {
      await api.stop();
    }
    const alice = chain.wallet("alice");
    const bob = chain.wallet("bob");
    await mintBonds(chain, alice.address, 100n);
    const store = openStore(t);
    const indexer = createIndexer(
      new RpcLogSource(chain.provider, chain.contracts()),
      store,
      chain.deployment.deploymentBlock,
    );

    const snapshot = await chain.provider.send("evm_snapshot", []);
    await transferBonds(chain, alice, bob.address, 40n);
    await indexer.syncOnce();
    const replaced = store.cursor()!;
    await chain.provider.send("evm_revert", [snapshot]);
    await transferBonds(chain, alice, bob.address, 15n);
    await chain.provider.send("evm_mine", []);
    await indexer.syncOnce();

    assert.ok(store.cursor()!.number > replaced.number);
    const holders = Object.fromEntries(store.holders().map((h) => [h.wallet, h.balance]));
    assert.deepEqual(holders, { [alice.address]: "85", [bob.address]: "15" });
  });
});
