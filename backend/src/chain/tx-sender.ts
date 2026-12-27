import { isError, type Provider, Transaction, type TransactionReceipt, type Wallet } from "ethers";

import { KeyedQueue } from "../keyed-queue.js";
import type { TransactionRepository } from "../persistence/transaction-repository.js";
import { replayRevert } from "./replay-revert.js";
import type { DecodedRevert, RevertDecoder } from "./revert-decoder.js";

const RECEIPT_TIMEOUT_MS = 60_000;

export interface Call {
  to: string;
  data: string;
}

export interface MinedTransaction {
  hash: string;
  status: "MINED";
  blockNumber: number;
  receipt: TransactionReceipt;
}

export class ContractRevertError extends Error {
  override name = "ContractRevertError";

  constructor(readonly revert: DecodedRevert) {
    super(revert.message);
  }
}

export class TransactionFailedError extends Error {
  override name = "TransactionFailedError";

  constructor(
    readonly hash: string,
    readonly reason: string,
  ) {
    super(`Transaction ${hash} failed: ${reason}`);
  }
}

export class TransactionPendingError extends Error {
  override name = "TransactionPendingError";

  constructor(
    readonly hash: string,
    readonly purpose: string,
  ) {
    super(`Transaction ${hash} is still pending`);
  }
}

export interface TxSenderOptions {
  provider: Provider;
  transactions: TransactionRepository;
  decoder: RevertDecoder;
  receiptTimeoutMs?: number;
}

export class TxSender {
  readonly #provider: Provider;
  readonly #transactions: TransactionRepository;
  readonly #decoder: RevertDecoder;
  readonly #receiptTimeoutMs: number;
  readonly #queue = new KeyedQueue();

  constructor(options: TxSenderOptions) {
    this.#provider = options.provider;
    this.#transactions = options.transactions;
    this.#decoder = options.decoder;
    this.#receiptTimeoutMs = options.receiptTimeoutMs ?? RECEIPT_TIMEOUT_MS;
  }

  // Queued by address: two roles held by one key must share the nonce sequence.
  send(signer: Wallet, purpose: string, call: Call): Promise<MinedTransaction> {
    return this.#queue.run(signer.address, async () => {
      const signed = await this.#sign(signer, call);
      const hash = Transaction.from(signed).hash as string;
      this.#transactions.insertPending({ hash, signer: signer.address, purpose });
      await this.#broadcast(signed, hash, purpose);
      return this.#waitForResult(hash, purpose);
    });
  }

  async #sign(signer: Wallet, { to, data }: Call): Promise<string> {
    const request = { from: signer.address, to, data };
    try {
      await this.#provider.call(request);
      const nonce = await this.#provider.getTransactionCount(signer.address, "pending");
      return await signer.signTransaction(await signer.populateTransaction({ ...request, nonce }));
    } catch (error) {
      if (!isError(error, "CALL_EXCEPTION")) throw error;
      throw new ContractRevertError(this.#decoder.decode(error.data));
    }
  }

  async #broadcast(signed: string, hash: string, purpose: string): Promise<void> {
    try {
      await this.#provider.broadcastTransaction(signed);
    } catch (error) {
      const known = await this.#isKnown(hash);
      if (known === null) throw new TransactionPendingError(hash, purpose);
      if (!known) {
        const reason = (error as { shortMessage?: string }).shortMessage ?? "Broadcast failed";
        this.#transactions.markFailed(hash, reason);
        throw new TransactionFailedError(hash, reason);
      }
    }
  }

  async #isKnown(hash: string): Promise<boolean | null> {
    try {
      return (
        (await this.#provider.getTransaction(hash)) !== null ||
        (await this.#provider.getTransactionReceipt(hash)) !== null
      );
    } catch {
      return null;
    }
  }

  async #waitForResult(hash: string, purpose: string): Promise<MinedTransaction> {
    const receipt = await this.#provider
      .waitForTransaction(hash, 1, this.#receiptTimeoutMs)
      .catch(() => null);
    if (!receipt) throw new TransactionPendingError(hash, purpose);

    const { blockNumber } = receipt;
    if (receipt.status !== 1) {
      const reason = await this.#explainFailure(hash, blockNumber);
      this.#transactions.markFailed(hash, reason, blockNumber);
      throw new TransactionFailedError(hash, reason);
    }
    this.#transactions.markMined(hash, blockNumber);
    return { hash, status: "MINED", blockNumber, receipt };
  }

  async #explainFailure(hash: string, blockNumber: number): Promise<string> {
    try {
      const transaction = await this.#provider.getTransaction(hash);
      if (transaction) {
        return await replayRevert(this.#provider, this.#decoder, transaction, blockNumber);
      }
    } catch {
      // The failure itself is certain; only its reason could not be read.
    }
    return "UNKNOWN: the reason could not be read";
  }
}
