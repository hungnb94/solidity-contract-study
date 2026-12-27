import { ZeroAddress } from "ethers";

import type { Contracts } from "../chain/contracts.js";
import { ECDSA_SCHEME, KYC_TOPIC, signKycClaim } from "../chain/kyc-claim.js";
import type { Signers } from "../chain/signers.js";
import type { Call, TxSender } from "../chain/tx-sender.js";
import { KeyedQueue } from "../keyed-queue.js";
import type { Investor, InvestorRepository } from "../persistence/investor-repository.js";
import { AppError } from "./errors.js";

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
        transaction = await this.#send(this.#signers.owner, "create-identity", call);
        identity = await idFactory.getIdentity(wallet);
      }
      this.#investors.insert({ wallet, identity, country });
      return { created: true, investor: { wallet, identity, country, transaction } };
    });
  }

  // At most one claim is active per wallet: a second one could be added by the
  // investor after a revocation and would restore the KYC.
  approve(wallet: string) {
    return this.#queue.run(wallet, async () => {
      const investor = this.#require(wallet);
      const { claimIssuer, identityRegistry, identityAt } = this.#contracts;
      const claim = await this.#usableClaim(investor);

      if (!(await identityRegistry.contains(wallet))) {
        const registration = await identityRegistry.registerIdentity.populateTransaction(
          wallet,
          investor.identity,
          investor.country,
        );
        await this.#txSender.send(this.#signers.agent, "register-identity", registration);
      }

      const data = identityAt(investor.identity).interface.encodeFunctionData("addClaim", [
        KYC_TOPIC,
        ECDSA_SCHEME,
        await claimIssuer.getAddress(),
        claim.signature,
        claim.data,
        "",
      ]);
      return { wallet, identity: investor.identity, call: { to: investor.identity, data, value: "0" } };
    });
  }

  revoke(wallet: string) {
    return this.#queue.run(wallet, async () => {
      this.#require(wallet);
      const claim = this.#investors.activeClaim(wallet);
      if (!claim) {
        throw new AppError(409, "NO_ACTIVE_CLAIM", "The investor has no active claim to revoke");
      }

      const { claimIssuer, identityRegistry } = this.#contracts;
      let transaction = null;
      // An earlier call may have timed out after its transaction was mined.
      if (!(await claimIssuer.isClaimRevoked(claim.signature))) {
        const call = await claimIssuer.revokeClaimBySignature.populateTransaction(claim.signature);
        transaction = await this.#send(this.#signers.owner, "revoke-claim", call);
      }
      if (await identityRegistry.contains(wallet)) {
        const call = await identityRegistry.deleteIdentity.populateTransaction(wallet);
        const removal = await this.#send(this.#signers.agent, "delete-identity", call);
        transaction ??= removal;
      }
      this.#investors.markRevoked(claim.signature);
      const verified: boolean = await identityRegistry.isVerified(wallet);
      return { wallet, verified, transaction };
    });
  }

  async #send(signer: Signers["owner"], purpose: string, call: Call) {
    const { hash, status, blockNumber } = await this.#txSender.send(signer, purpose, call);
    return { hash, status, blockNumber };
  }

  #require(wallet: string): Investor {
    const investor = this.#investors.find(wallet);
    if (!investor) throw new AppError(404, "NOT_FOUND", "Unknown investor");
    return investor;
  }

  async #usableClaim({ wallet, identity }: Investor) {
    const active = this.#investors.activeClaim(wallet);
    if (active) {
      if (!(await this.#contracts.claimIssuer.isClaimRevoked(active.signature))) return active;
      this.#investors.markRevoked(active.signature);
    }
    const claim = await signKycClaim(this.#signers.claimSigner, identity);
    this.#investors.addClaim({ wallet, ...claim });
    return claim;
  }
}
