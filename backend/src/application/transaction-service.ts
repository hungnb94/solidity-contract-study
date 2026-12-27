import type { Provider } from "ethers";

import { replayRevert } from "../chain/replay-revert.js";
import type { RevertDecoder } from "../chain/revert-decoder.js";
import type {
  TransactionRepository,
  TransactionStatus,
} from "../persistence/transaction-repository.js";
import { AppError } from "./errors.js";

export interface TransactionView {
  hash: string;
  status: TransactionStatus;
  blockNumber: number | null;
  from: string | null;
  to: string | null;
  gasUsed: string | null;
  error: string | null;
}

export class TransactionService {
  readonly #provider: Provider;
  readonly #transactions: TransactionRepository;
  readonly #decoder: RevertDecoder;

  constructor(provider: Provider, transactions: TransactionRepository, decoder: RevertDecoder) {
    this.#provider = provider;
    this.#transactions = transactions;
    this.#decoder = decoder;
  }

  // The chain wins over the database, which can lag behind or miss other senders.
  async find(hash: string): Promise<TransactionView> {
    const [receipt, transaction] = await Promise.all([
      this.#provider.getTransactionReceipt(hash),
      this.#provider.getTransaction(hash),
    ]);
    if (receipt && transaction) {
      const { blockNumber, from, to, gasUsed } = receipt;
      const failed = receipt.status !== 1;
      return {
        hash,
        status: failed ? "FAILED" : "MINED",
        blockNumber,
        from,
        to,
        gasUsed: String(gasUsed),
        error: failed
          ? await replayRevert(this.#provider, this.#decoder, transaction, blockNumber)
          : null,
      };
    }

    const record = this.#transactions.find(hash);
    if (record) {
      const { status, blockNumber, signer, error } = record;
      return { hash, status, blockNumber, from: signer, to: null, gasUsed: null, error };
    }
    if (transaction) {
      const { from, to } = transaction;
      return { hash, status: "PENDING", blockNumber: null, from, to, gasUsed: null, error: null };
    }
    throw new AppError(404, "NOT_FOUND", "Unknown transaction");
  }
}
