import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";

import { ZeroAddress } from "ethers";

import type { ChainEvent } from "../src/indexer/log-source.js";
import { openDatabase } from "../src/persistence/database.js";
import { SqliteEventStore } from "../src/persistence/sqlite-event-store.js";

const ALICE = "0x1111111111111111111111111111111111111111";
const BOB = "0x2222222222222222222222222222222222222222";
const CAROL = "0x3333333333333333333333333333333333333333";

let sequence = 0;
const event = (blockNumber: number, name: string, args: ChainEvent["args"]): ChainEvent => ({
  transactionHash: `0x${++sequence}`,
  logIndex: 0,
  blockNumber,
  contract: "0xcontract",
  name,
  args,
});
const transfer = (blockNumber: number, from: string, to: string, value: string) =>
  event(blockNumber, "Transfer", { from, to, value });
const block = (number: number) => ({ number, hash: `0xblock${number}` });

function openStore(t: TestContext) {
  const database = openDatabase(":memory:");
  t.after(() => database.close());
  return new SqliteEventStore(database);
}

describe("SqliteEventStore", () => {
  it("counts an event once however often it is appended", (t) => {
    const store = openStore(t);
    const mint = transfer(1, ZeroAddress, ALICE, "100");

    store.append([mint], [block(1)]);
    store.append([mint], [block(1)]);

    assert.deepEqual(store.holders(), [{ wallet: ALICE, balance: "100" }]);
  });

  it("derives balances from transfers, mints and burns", (t) => {
    const store = openStore(t);

    store.append(
      [
        transfer(1, ZeroAddress, ALICE, "100"),
        transfer(2, ALICE, BOB, "40"),
        transfer(2, BOB, ZeroAddress, "40"),
      ],
      [block(1), block(2), block(5)],
    );

    assert.deepEqual(store.holders(), [{ wallet: ALICE, balance: "60" }]);
    assert.deepEqual(store.cursor(), block(5));
    assert.deepEqual([...store.blocksDescending()], [block(5), block(2), block(1)]);
  });

  it("forgets everything from a block on rollback", (t) => {
    const store = openStore(t);
    store.append(
      [transfer(1, ZeroAddress, ALICE, "100"), transfer(3, ALICE, BOB, "40")],
      [block(1), block(3)],
    );

    store.rollbackFrom(2);

    assert.deepEqual(store.holders(), [{ wallet: ALICE, balance: "100" }]);
    assert.deepEqual(store.cursor(), block(1));
  });

  it("appends nothing when one event cannot be stored", (t) => {
    const store = openStore(t);

    assert.throws(
      () =>
        store.append(
          [transfer(1, ZeroAddress, ALICE, "1"), transfer(9, ZeroAddress, ALICE, "1")],
          [block(1)],
        ),
      /FOREIGN KEY/,
    );

    assert.equal(store.cursor(), null);
    assert.deepEqual(store.holders(), []);
  });

  it("refuses a value that does not fit in 64 bits", (t) => {
    const store = openStore(t);

    assert.throws(
      () =>
        store.append(
          [transfer(1, ZeroAddress, ALICE, "9223372036854775808")],
          [block(1)],
        ),
      /does not fit/,
    );

    assert.equal(store.cursor(), null);
  });

  it("moves coupon units with a reassigned claim", (t) => {
    const store = openStore(t);
    store.append(
      [
        transfer(1, ZeroAddress, ALICE, "60"),
        transfer(1, ZeroAddress, BOB, "40"),
        event(3, "CouponDeclared", {
          couponId: "0",
          recordBlock: "2",
          amountPerBond: "5",
          totalAmount: "500",
        }),
        transfer(4, ALICE, CAROL, "60"),
        event(5, "CouponClaimed", { couponId: "0", wallet: BOB, amount: "200" }),
        event(6, "ClaimReassigned", {
          couponId: "0",
          lostWallet: ALICE,
          newWallet: CAROL,
          units: "60",
        }),
      ],
      [1, 3, 4, 5, 6].map(block),
    );

    assert.deepEqual(store.coupon(0), {
      id: 0,
      recordBlock: 2,
      amountPerBond: "5",
      totalAmount: "500",
    });
    assert.equal(store.coupon(1), null);
    assert.deepEqual(store.couponUnits(0), [
      { wallet: BOB, units: "40" },
      { wallet: CAROL, units: "60" },
    ]);
    assert.deepEqual(
      store.claims(0).map(({ wallet, amount }) => ({ wallet, amount })),
      [{ wallet: BOB, amount: "200" }],
    );
  });
});
