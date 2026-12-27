import type { Provider } from "ethers";

import type { Contracts } from "../chain/contracts.js";
import type { Signers } from "../chain/signers.js";
import type { MinedTransaction, TxSender } from "../chain/tx-sender.js";
import { KeyedQueue } from "../keyed-queue.js";
import { AppError } from "./errors.js";

export interface CouponServiceOptions {
  provider: Provider;
  contracts: Contracts;
  signers: Signers;
  txSender: TxSender;
}

export class CouponService {
  readonly #options: CouponServiceOptions;
  readonly #queue = new KeyedQueue();

  constructor(options: CouponServiceOptions) {
    this.#options = options;
  }

  // Declarations run one at a time: each one sets the owner's allowance and then spends it.
  declare(recordBlock: number, amountPerBond: bigint) {
    return this.#queue.run("declare", async () => {
      const { provider, contracts, signers, txSender } = this.#options;
      if (recordBlock >= (await provider.getBlockNumber())) {
        throw new AppError(400, "INVALID_INPUT", "recordBlock must be a past block");
      }

      await this.#approveFunding(recordBlock, amountPerBond);
      const call = await contracts.couponDistributor.declareCoupon.populateTransaction(
        recordBlock,
        amountPerBond,
      );
      const sent = await txSender.send(signers.owner, "declare-coupon", call);
      const { couponId, totalAmount } = this.#declaredEvent(sent);
      const { hash, status, blockNumber } = sent;
      return {
        id: Number(couponId),
        recordBlock,
        amountPerBond: String(amountPerBond),
        totalAmount: String(totalAmount),
        transaction: { hash, status, blockNumber },
      };
    });
  }

  // Approves only when the declaration can then succeed; otherwise the declaration
  // itself reports why it cannot.
  async #approveFunding(recordBlock: number, amountPerBond: bigint): Promise<void> {
    const { contracts, signers, txSender } = this.#options;
    const { compliance, balanceHistoryModule, couponDistributor, mockUSD } = contracts;
    const owner = signers.owner.address;
    const spender = await couponDistributor.getAddress();
    const [supply, used, balance, allowance] = await Promise.all([
      balanceHistoryModule.totalSupplyAt(await compliance.getAddress(), recordBlock),
      couponDistributor.recordBlockUsed(recordBlock),
      mockUSD.balanceOf(owner),
      mockUSD.allowance(owner, spender),
    ]);
    const total: bigint = supply * amountPerBond;
    if (used || balance < total || allowance >= total) return;

    const approval = await mockUSD.approve.populateTransaction(spender, total);
    await txSender.send(signers.owner, "approve-coupon-funding", approval);
  }

  #declaredEvent({ receipt }: MinedTransaction) {
    const { interface: abi } = this.#options.contracts.couponDistributor;
    for (const log of receipt.logs) {
      const parsed = abi.parseLog(log);
      if (parsed?.name === "CouponDeclared") {
        return { couponId: parsed.args.couponId, totalAmount: parsed.args.totalAmount };
      }
    }
    throw new Error(`Transaction ${receipt.hash} has no CouponDeclared event`);
  }
}
