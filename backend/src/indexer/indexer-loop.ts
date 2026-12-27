import type { Logger } from "../logger.js";
import type { Indexer } from "./indexer.js";

export class IndexerLoop {
  readonly #indexer: Indexer;
  readonly #intervalMs: number;
  readonly #logger: Logger;
  #timer: NodeJS.Timeout | undefined;
  #running: Promise<void> = Promise.resolve();
  readonly #stopping = new AbortController();

  constructor(indexer: Indexer, intervalMs: number, logger: Logger) {
    this.#indexer = indexer;
    this.#intervalMs = intervalMs;
    this.#logger = logger;
  }

  start(): void {
    this.#runThenSchedule();
  }

  async stop(): Promise<void> {
    this.#stopping.abort();
    clearTimeout(this.#timer);
    await this.#running;
  }

  // The next run is scheduled only after this one, so two syncs never overlap.
  #runThenSchedule(): void {
    this.#running = this.#indexer
      .syncOnce(this.#stopping.signal)
      .catch((error) => {
        this.#logger.error("indexer_sync_failed", {
          error: error?.shortMessage ?? error?.message,
        });
      })
      .then(() => {
        if (this.#stopping.signal.aborted) return;
        this.#timer = setTimeout(() => this.#runThenSchedule(), this.#intervalMs);
      });
  }
}
