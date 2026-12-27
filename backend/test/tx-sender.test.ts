import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { ZeroAddress } from "ethers";

import { RevertDecoder } from "../src/chain/revert-decoder.js";
import {
  ContractRevertError,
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
});
