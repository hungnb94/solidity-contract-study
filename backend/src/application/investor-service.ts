import { ZeroAddress } from "ethers";

import type { Contracts } from "../chain/contracts.js";
import type { Signers } from "../chain/signers.js";
import type { MinedTransaction, TxSender } from "../chain/tx-sender.js";
import { KeyedQueue } from "../keyed-queue.js";
import type { InvestorRepository } from "../persistence/investor-repository.js";

export interface InvestorServiceOptions {
  contracts: Contracts;
  signers: Signers;
  txSender: TxSender;
  investors: InvestorRepository;
}

export class InvestorService {
  readonly #contracts: Contracts;
  readonly #signers: Signers;
  readonly #txSender: TxSender;
  readonly #investors: InvestorRepository;
  readonly #queue = new KeyedQueue();

  constructor({ contracts, signers, txSender, investors }: InvestorServiceOptions) {
    this.#contracts = contracts;
    this.#signers = signers;
    this.#txSender = txSender;
    this.#investors = investors;
  }

  // Queued by wallet so that concurrent requests cannot both act on the same missing state.
  create(wallet: string, country: number) {
    return this.#queue.run(wallet, async () => {
      const existing = this.#investors.find(wallet);
      if (existing) {
        const { identity, country } = existing;
        return { created: false, investor: { wallet, identity, country, transaction: null } };
      }

      const { idFactory } = this.#contracts;
      let identity: string = await idFactory.getIdentity(wallet);
      let transaction = null;
      if (identity === ZeroAddress) {
        const call = await idFactory.createIdentity.populateTransaction(wallet, wallet);
        transaction = summarize(
          await this.#txSender.send(this.#signers.owner, "create-identity", call),
        );
        identity = await idFactory.getIdentity(wallet);
      }
      this.#investors.insert({ wallet, identity, country });
      return { created: true, investor: { wallet, identity, country, transaction } };
    });
  }
}

function summarize({ hash, status, blockNumber }: MinedTransaction) {
  return { hash, status, blockNumber };
}
