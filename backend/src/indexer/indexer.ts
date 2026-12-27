import type { SqliteEventStore } from "../persistence/sqlite-event-store.js";
import type { BlockRef, LogSource } from "./log-source.js";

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

  async syncOnce(signal?: AbortSignal): Promise<void> {
    const { source, store, startBlock, confirmations, blockRange } = this.#options;
    await this.#rollBackReorg();
    const safeHead = (await source.headBlock()) - confirmations;
    const cursor = store.cursor();
    for (let from = cursor ? cursor.number + 1 : startBlock; from <= safeHead && !signal?.aborted; from += blockRange) {
      const to = Math.min(from + blockRange - 1, safeHead);
      const { events, blocks } = await source.read({ from, to });
      // A reorg during the read would otherwise be hidden behind the new cursor.
      if (!(await this.#isOnChain(store.cursor()))) return;
      store.append(events, blocks);
    }
  }

  async #rollBackReorg(): Promise<void> {
    const { store } = this.#options;
    if (await this.#isOnChain(store.cursor())) return;
    for (const block of store.blocksDescending()) {
      if (await this.#isOnChain(block)) {
        store.rollbackFrom(block.number + 1);
        return;
      }
    }
    store.rollbackFrom(0);
  }

  async #isOnChain(block: BlockRef | null): Promise<boolean> {
    return !block || (await this.#options.source.blockHash(block.number)) === block.hash;
  }
}
