import type { DatabaseSync, SQLInputValue } from "node:sqlite";

import type { BlockRef, ChainEvent } from "../indexer/log-source.js";
import { inTransaction } from "./database.js";

const MAX_SQL_INTEGER = 2n ** 63n - 1n;
// The arguments that the views add up as SQL integers.
const SUMMED_ARGS = ["value", "units"];

export interface Holder {
  wallet: string;
  balance: string;
}

export interface CouponRecord {
  id: number;
  recordBlock: number;
  amountPerBond: string;
  totalAmount: string;
}

export interface ClaimRecord {
  wallet: string;
  amount: string;
  transactionHash: string;
}

export interface CouponUnits {
  wallet: string;
  units: string;
}

export class SqliteEventStore {
  readonly #database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.#database = database;
  }

  cursor(): BlockRef | null {
    const sql = "SELECT number, hash FROM indexed_blocks ORDER BY number DESC LIMIT 1";
    return this.#all<BlockRef>(sql)[0] ?? null;
  }

  blocksDescending(): Iterable<BlockRef> {
    return this.#all<BlockRef>("SELECT number, hash FROM indexed_blocks ORDER BY number DESC");
  }

  append(events: ChainEvent[], blocks: BlockRef[]): void {
    events.forEach(assertFitsSql);
    inTransaction(this.#database, () => {
      const insertBlock = this.#database.prepare(
        "INSERT INTO indexed_blocks (number, hash) VALUES (?, ?) ON CONFLICT (number) DO NOTHING",
      );
      for (const { number, hash } of blocks) insertBlock.run(number, hash);

      const insertEvent = this.#database.prepare(
        `INSERT INTO chain_events (tx_hash, log_index, block_number, contract, name, args)
         VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (tx_hash, log_index) DO NOTHING`,
      );
      for (const event of events) {
        insertEvent.run(
          event.transactionHash,
          event.logIndex,
          event.blockNumber,
          event.contract,
          event.name,
          JSON.stringify(event.args),
        );
      }
    });
  }

  rollbackFrom(blockNumber: number): void {
    inTransaction(this.#database, () => {
      this.#database.prepare("DELETE FROM chain_events WHERE block_number >= ?").run(blockNumber);
      this.#database.prepare("DELETE FROM indexed_blocks WHERE number >= ?").run(blockNumber);
    });
  }

  holders(): Holder[] {
    return this.#all("SELECT wallet, balance FROM holder_balances ORDER BY wallet");
  }

  coupon(id: number): CouponRecord | null {
    const rows = this.#all<CouponRecord>(
      `SELECT id, record_block AS recordBlock, amount_per_bond AS amountPerBond,
              total_amount AS totalAmount
       FROM coupons WHERE id = ?`,
      id,
    );
    return rows[0] ?? null;
  }

  claims(couponId: number): ClaimRecord[] {
    return this.#all(
      `SELECT wallet, amount, tx_hash AS transactionHash FROM coupon_claims
       WHERE coupon_id = ? ORDER BY block_number, log_index`,
      couponId,
    );
  }

  couponUnits(couponId: number): CouponUnits[] {
    return this.#all(
      "SELECT wallet, units FROM coupon_units WHERE coupon_id = ? ORDER BY wallet",
      couponId,
    );
  }

  // Rows come back without a prototype, so they are copied into plain objects.
  #all<T>(sql: string, ...parameters: SQLInputValue[]): T[] {
    const rows = this.#database.prepare(sql).all(...parameters);
    return rows.map((row) => ({ ...row }) as unknown as T);
  }
}

function assertFitsSql({ name, args }: ChainEvent): void {
  for (const argument of SUMMED_ARGS) {
    if (argument in args && BigInt(args[argument]) > MAX_SQL_INTEGER) {
      throw new Error(`The ${argument} of ${name} does not fit in the database`);
    }
  }
}
