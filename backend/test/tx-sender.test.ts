import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { type Provider, ZeroAddress } from "ethers";

import { RevertDecoder } from "../src/chain/revert-decoder.js";
import {
  ContractRevertError,
  TransactionFailedError,
  TransactionPendingError,
  TxSender,
  type TxSenderOptions,
} from "../src/chain/tx-sender.js";
import { openDatabase } from "../src/persistence/database.js";
import { TransactionRepository } from "../src/persistence/transaction-repository.js";
import { type TestChain, startChain } from "./support/chain.js";

describe("TxSender", () => {
  let chain: TestChain;
  const database = openDatabase(":memory:");
  const transactions = new TransactionRepository(database);

  before(async () => {
    chain = await startChain();
  });

  after(async () => {
    await chain?.stop();
    database.close();
  });

  const createSender = (options: Partial<TxSenderOptions> = {}) =>
    new TxSender({
      provider: chain.provider,
      transactions,
      decoder: new RevertDecoder(Object.values(chain.abis)),
      ...options,
    });
  const mint = (to: string) => chain.contracts().mockUSD.mint.populateTransaction(to, 1n);
  const countRecords = () =>
    database.prepare("SELECT COUNT(*) AS count FROM transactions").get()?.count;

  it("gives concurrent sends of one signer consecutive nonces", async () => {
    const sender = createSender();
    const owner = chain.wallet("owner");
    const call = await mint(owner.address);

    const sent = await Promise.all(
      Array.from({ length: 5 }, () => sender.send(owner, "mint", call)),
    );

    const nonces = await Promise.all(
      sent.map(async ({ hash }) => (await chain.provider.getTransaction(hash))?.nonce),
    );
    assert.deepEqual(
      nonces,
      nonces.map((_, index) => Number(nonces[0]) + index),
    );
    for (const { hash, blockNumber } of sent) {
      const record = transactions.find(hash);
      assert.equal(record?.status, "MINED");
      assert.equal(record?.blockNumber, blockNumber);
    }
  });

  it("sends and records nothing when the static call reverts", async () => {
    const alice = chain.wallet("alice");
    const before = countRecords();

    await assert.rejects(
      createSender().send(alice, "mint", await mint(alice.address)),
      (error: Error) => {
        assert.ok(error instanceof ContractRevertError);
        assert.equal(error.message, "Ownable: caller is not the owner");
        return true;
      },
    );

    assert.equal(countRecords(), before);
    assert.equal(await chain.provider.getTransactionCount(alice.address, "pending"), 0);
  });

  it("keeps the queue working after a failed send", async () => {
    const sender = createSender();
    const owner = chain.wallet("owner");

    const [failed, succeeded] = await Promise.allSettled([
      sender.send(owner, "mint", await mint(ZeroAddress)),
      sender.send(owner, "mint", await mint(owner.address)),
    ]);

    assert.equal(failed.status, "rejected");
    assert.equal(succeeded.status, "fulfilled");
  });

  it("leaves a transaction PENDING when no receipt arrives in time", async () => {
    const owner = chain.wallet("owner");
    const call = await mint(owner.address);
    await chain.provider.send("evm_setAutomine", [false]);
    try {
      await assert.rejects(
        createSender({ receiptTimeoutMs: 300 }).send(owner, "mint", call),
        (error: Error) => {
          assert.ok(error instanceof TransactionPendingError);
          assert.equal(error.purpose, "mint");
          assert.equal(transactions.find(error.hash)?.status, "PENDING");
          return true;
        },
      );
    } finally {
      await chain.provider.send("evm_setAutomine", [true]);
      await chain.provider.send("evm_mine", []);
    }
  });

  // The real node answers everything that is not replaced.
  const faulty = (replaced: Partial<Record<keyof Provider, unknown>>) =>
    new Proxy<Provider>(chain.provider, {
      get(target, key) {
        if (key in replaced) return replaced[key as keyof Provider];
        const value = Reflect.get(target, key, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  const lost = () => Promise.reject(new Error("socket hang up"));
  // Each case signs a different amount, so that no two of them share a hash.
  const mintAmount = (amount: bigint) =>
    chain.contracts().mockUSD.mint.populateTransaction(chain.wallet("owner").address, amount);

  async function failedSend(provider: Provider, amount: bigint) {
    const call = await mintAmount(amount);
    let failure: unknown;
    await assert.rejects(
      createSender({ provider }).send(chain.wallet("owner"), "mint", call),
      (error) => {
        failure = error;
        return true;
      },
    );
    return failure;
  }

  it("marks a transaction FAILED when its broadcast fails and the node has not seen it", async () => {
    const error = await failedSend(faulty({ broadcastTransaction: lost }), 2n);

    assert.ok(error instanceof TransactionFailedError);
    assert.equal(error.reason, "Broadcast failed");
    assert.equal(transactions.find(error.hash)?.status, "FAILED");
  });

  it("leaves a transaction PENDING when the node cannot be asked about it", async () => {
    const provider = faulty({ broadcastTransaction: lost, getTransaction: lost });

    const error = await failedSend(provider, 3n);

    assert.ok(error instanceof TransactionPendingError);
    assert.equal(transactions.find(error.hash)?.status, "PENDING");
  });

  it("follows a transaction that the node received although the broadcast failed", async () => {
    const provider = faulty({
      broadcastTransaction: async (signed: string) => {
        await chain.provider.broadcastTransaction(signed);
        return lost();
      },
    });

    const sent = await createSender({ provider }).send(
      chain.wallet("owner"),
      "mint",
      await mintAmount(4n),
    );

    assert.equal(transactions.find(sent.hash)?.status, "MINED");
  });

  it("marks a mined transaction with status 0 FAILED with its revert reason", async () => {
    const alice = chain.wallet("alice");
    const { to, data } = await mint(alice.address);
    const provider = faulty({
      waitForTransaction: async (hash: string) => {
        const receipt = await chain.provider.waitForTransaction(hash);
        return { status: 0, blockNumber: receipt?.blockNumber };
      },
      // Replaying this call reverts: alice does not own the token.
      getTransaction: async () => ({
        from: alice.address,
        to,
        data,
        value: 0n,
        gasLimit: 100_000n,
      }),
    });

    const error = await failedSend(provider, 5n);

    assert.ok(error instanceof TransactionFailedError);
    assert.equal(error.reason, "Ownable: caller is not the owner");
    const record = transactions.find(error.hash);
    assert.equal(record?.status, "FAILED");
    assert.equal(record?.error, error.reason);
    assert.ok(record?.blockNumber);
  });
});
