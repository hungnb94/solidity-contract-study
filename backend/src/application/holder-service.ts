import type { Contracts } from "../chain/contracts.js";
import type { Logger } from "../logger.js";
import type { SqliteEventStore } from "../persistence/sqlite-event-store.js";

export class HolderService {
  readonly #store: SqliteEventStore;
  readonly #contracts: Contracts;
  readonly #logger: Logger;

  constructor(store: SqliteEventStore, contracts: Contracts, logger: Logger) {
    this.#store = store;
    this.#contracts = contracts;
    this.#logger = logger;
  }

  async getHolders() {
    // Read together, before any await, so that both describe the same block.
    const cursor = this.#store.cursor();
    const holders = this.#store.holders();
    if (!cursor) {
      return { indexedBlock: null, totalSupply: "0", reconciled: false, holders };
    }

    const indexedBlock = cursor.number;
    const totalSupply: bigint = await this.#contracts.token.totalSupply({ blockTag: indexedBlock });
    const indexedSupply = holders.reduce((sum, { balance }) => sum + BigInt(balance), 0n);
    const reconciled = indexedSupply === totalSupply;
    if (!reconciled) {
      this.#logger.error("holders_do_not_match_supply", {
        indexedBlock,
        indexedSupply,
        totalSupply,
      });
    }
    return { indexedBlock, totalSupply: String(totalSupply), reconciled, holders };
  }
}
