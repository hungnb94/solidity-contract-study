import type { SqliteEventStore } from "../persistence/sqlite-event-store.js";
import type { LogSource } from "./log-source.js";

export interface IndexerOptions {
  source: LogSource;
  store: SqliteEventStore;
  startBlock: number;
  confirmations: number;
  blockRange: number;
}

export class Indexer {
  readonly #options: IndexerOptions;

  constructor(options: IndexerOptions) {
    this.#options = options;
  }

  async syncOnce(): Promise<void> {
    const { source, store, startBlock, confirmations, blockRange } = this.#options;
    const safeHead = (await source.headBlock()) - confirmations;
    const cursor = store.cursor();
    for (let from = cursor ? cursor.number + 1 : startBlock; from <= safeHead; from += blockRange) {
      const to = Math.min(from + blockRange - 1, safeHead);
      const { events, blocks } = await source.read({ from, to });
      store.append(events, blocks);
    }
  }
}
