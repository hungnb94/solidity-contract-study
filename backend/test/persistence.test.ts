import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { bindDeployment, openDatabase } from "../src/persistence/database.js";
import { InvestorRepository } from "../src/persistence/investor-repository.js";
import { TransactionRepository } from "../src/persistence/transaction-repository.js";

const investor = { wallet: "0xwallet", identity: "0xidentity", country: 704 };
const deployment = { chainId: 31337, token: "0xtoken", startBlockHash: "0xblock" };

describe("database", () => {
  it("can be reopened without running migrations again", (t) => {
    const directory = mkdtempSync(join(tmpdir(), "bond-db-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const path = join(directory, "nested", "bond.sqlite");

    const first = openDatabase(path);
    const version = first.prepare("PRAGMA user_version").get()?.user_version;
    new InvestorRepository(first).insert(investor);
    first.close();
    const second = openDatabase(path);
    t.after(() => second.close());

    assert.equal(second.prepare("PRAGMA user_version").get()?.user_version, version);
    assert.equal(new InvestorRepository(second).find(investor.wallet)?.country, 704);
  });

  it("refuses a database of another deployment", (t) => {
    const database = openDatabase(":memory:");
    t.after(() => database.close());

    bindDeployment(database, deployment);
    bindDeployment(database, deployment);

    for (const change of [{ chainId: 1 }, { token: "0xother" }, { startBlockHash: "0xother" }]) {
      assert.throws(
        () => bindDeployment(database, { ...deployment, ...change }),
        /another deployment/,
      );
    }
  });
});

describe("InvestorRepository", () => {
  const open = () => {
    const database = openDatabase(":memory:");
    const investors = new InvestorRepository(database);
    investors.insert(investor);
    return { database, investors };
  };
  const claim = (signature: string) => ({ signature, wallet: investor.wallet, data: "0x01" });

  it("allows one active claim per wallet", (t) => {
    const { database, investors } = open();
    t.after(() => database.close());
    investors.addClaim(claim("0xfirst"));

    assert.throws(() => investors.addClaim(claim("0xsecond")), /UNIQUE/);

    investors.markRevoked("0xfirst");
    assert.equal(investors.activeClaim(investor.wallet), null);
    investors.addClaim(claim("0xsecond"));
    assert.equal(investors.activeClaim(investor.wallet)?.signature, "0xsecond");
  });

  it("rejects a claim for an unknown wallet", (t) => {
    const { database, investors } = open();
    t.after(() => database.close());

    assert.throws(
      () => investors.addClaim({ signature: "0x", wallet: "0xnobody", data: "0x" }),
      /FOREIGN KEY/,
    );
  });
});

describe("TransactionRepository", () => {
  it("moves a pending transaction to its result", (t) => {
    const database = openDatabase(":memory:");
    t.after(() => database.close());
    const transactions = new TransactionRepository(database);
    for (const hash of ["0xmined", "0xfailed"]) {
      transactions.insertPending({ hash, signer: "0xsigner", purpose: "test" });
    }
    assert.equal(transactions.find("0xmined")?.status, "PENDING");

    transactions.markMined("0xmined", 7);
    transactions.markFailed("0xfailed", "reverted", 8);

    assert.deepEqual(transactions.find("0xmined"), {
      hash: "0xmined",
      signer: "0xsigner",
      purpose: "test",
      status: "MINED",
      blockNumber: 7,
      error: null,
    });
    assert.equal(transactions.find("0xfailed")?.status, "FAILED");
    assert.equal(transactions.find("0xfailed")?.error, "reverted");
    assert.equal(transactions.find("0xunknown"), null);
  });
});
