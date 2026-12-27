import type { DatabaseSync } from "node:sqlite";

export type TransactionStatus = "PENDING" | "MINED" | "FAILED";

export interface TransactionRecord {
  hash: string;
  signer: string;
  purpose: string;
  status: TransactionStatus;
  blockNumber: number | null;
  error: string | null;
}

export class TransactionRepository {
  readonly #database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.#database = database;
  }

  insertPending({ hash, signer, purpose }: Pick<TransactionRecord, "hash" | "signer" | "purpose">) {
    const now = new Date().toISOString();
    this.#database
      .prepare(
        `INSERT INTO transactions (hash, signer, purpose, status, created_at, updated_at)
         VALUES (?, ?, ?, 'PENDING', ?, ?)`,
      )
      .run(hash, signer, purpose, now, now);
  }

  markMined(hash: string, blockNumber: number) {
    this.#finish(hash, "MINED", blockNumber, null);
  }

  markFailed(hash: string, error: string, blockNumber: number | null = null) {
    this.#finish(hash, "FAILED", blockNumber, error);
  }

  find(hash: string): TransactionRecord | null {
    const row = this.#database
      .prepare(
        `SELECT hash, signer, purpose, status, block_number AS blockNumber, error
         FROM transactions WHERE hash = ?`,
      )
      .get(hash);
    return row ? ({ ...row } as unknown as TransactionRecord) : null;
  }

  #finish(
    hash: string,
    status: TransactionStatus,
    blockNumber: number | null,
    error: string | null,
  ) {
    this.#database
      .prepare(
        `UPDATE transactions SET status = ?, block_number = ?, error = ?, updated_at = ?
         WHERE hash = ?`,
      )
      .run(status, blockNumber, error, new Date().toISOString(), hash);
  }
}
