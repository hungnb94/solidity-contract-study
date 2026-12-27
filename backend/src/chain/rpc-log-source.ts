import type { Contract, Log, Provider } from "ethers";

import type { BlockRange, BlockRef, ChainEvent, LogSource } from "../indexer/log-source.js";
import type { Contracts } from "./contracts.js";

const COUPON_EVENTS = ["CouponDeclared", "CouponClaimed", "ClaimReassigned"];

export class RpcLogSource implements LogSource {
  readonly #provider: Provider;
  readonly #watched: { contract: Contract; events: string[] }[];

  constructor(provider: Provider, { token, couponDistributor }: Contracts) {
    this.#provider = provider;
    this.#watched = [
      { contract: token, events: ["Transfer"] },
      { contract: couponDistributor, events: COUPON_EVENTS },
    ];
  }

  headBlock(): Promise<number> {
    return this.#provider.getBlockNumber();
  }

  async blockHash(blockNumber: number): Promise<string | null> {
    return (await this.#provider.getBlock(blockNumber))?.hash ?? null;
  }

  async read({ from, to }: BlockRange): Promise<{ events: ChainEvent[]; blocks: BlockRef[] }> {
    const hashBefore = await this.blockHash(to);
    const logs = await Promise.all(
      this.#watched.map(async ({ contract, events }) => {
        const address = await contract.getAddress();
        const topics = [events.map((name) => contract.interface.getEvent(name)!.topicHash)];
        const filter = { address, topics, fromBlock: from, toBlock: to };
        const found = await this.#provider.getLogs(filter);
        return found.map((log) => ({ log, event: toEvent(contract, log) }));
      }),
    );
    const hashAfter = await this.blockHash(to);
    if (!hashBefore || hashBefore !== hashAfter) {
      throw new Error(`Block ${to} changed while its logs were read`);
    }

    const hashes = new Map([[to, hashAfter]]);
    for (const { log } of logs.flat()) {
      if ((hashes.get(log.blockNumber) ?? log.blockHash) !== log.blockHash) {
        throw new Error(`Block ${log.blockNumber} changed while its logs were read`);
      }
      hashes.set(log.blockNumber, log.blockHash);
    }
    return {
      events: logs.flat().map(({ event }) => event),
      blocks: [...hashes].map(([number, hash]) => ({ number, hash })),
    };
  }
}

function toEvent(contract: Contract, log: Log): ChainEvent {
  const parsed = contract.interface.parseLog(log)!;
  const args = Object.fromEntries(
    parsed.fragment.inputs.map((input, index) => [input.name, String(parsed.args[index])]),
  );
  return {
    transactionHash: log.transactionHash,
    logIndex: log.index,
    blockNumber: log.blockNumber,
    contract: log.address,
    name: parsed.name,
    args,
  };
}
