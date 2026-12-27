import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { IndexerLoop } from "../src/indexer/indexer-loop.js";
import { Indexer } from "../src/indexer/indexer.js";
import type { LogSource } from "../src/indexer/log-source.js";
import { createLogger } from "../src/logger.js";
import { openDatabase } from "../src/persistence/database.js";
import { SqliteEventStore } from "../src/persistence/sqlite-event-store.js";

describe("IndexerLoop", () => {
  it("stops after the range it is reading, not after the whole backlog", async () => {
    const database = openDatabase(":memory:");
    const store = new SqliteEventStore(database);
    let reads = 0;
    let stopped: Promise<void> | undefined;
    let requestStop = () => {};
    const stopRequested = new Promise<void>((resolve) => (requestStop = resolve));
    const source: LogSource = {
      headBlock: async () => 100,
      blockHash: async (number) => `hash-${number}`,
      read: async ({ to }) => {
        reads += 1;
        stopped ??= loop.stop();
        requestStop();
        return { events: [], blocks: [{ number: to, hash: `hash-${to}` }] };
      },
    };
    const indexer = new Indexer({
      source,
      store,
      startBlock: 1,
      confirmations: 0,
      blockRange: 10,
    });
    const loop = new IndexerLoop(indexer, 1, createLogger(() => {}));

    loop.start();
    await stopRequested;
    await stopped;

    assert.equal(reads, 1);
    assert.equal(store.cursor()?.number, 10);
    database.close();
  });
});
