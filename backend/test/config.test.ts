import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Wallet } from "ethers";

import { loadConfig } from "../src/config.js";
import { createLogger } from "../src/logger.js";

const SEPOLIA = 11155111;

const secrets = () => ({
  API_KEY: "production-api-key",
  OWNER_PRIVATE_KEY: Wallet.createRandom().privateKey,
  AGENT_PRIVATE_KEY: Wallet.createRandom().privateKey,
  CLAIM_SIGNER_PRIVATE_KEY: Wallet.createRandom().privateKey,
});

describe("loadConfig", () => {
  it("uses the Hardhat test accounts and defaults on the local chain", () => {
    const config = loadConfig({}, 31337);

    assert.equal(new Wallet(config.ownerPrivateKey).address, "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266");
    assert.equal(new Wallet(config.agentPrivateKey).address, "0x70997970C51812dc3A010C7d01b50e0d17dc79C8");
    assert.equal(
      new Wallet(config.claimSignerPrivateKey).address,
      "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    );
    assert.equal(config.apiKey, "local-dev-key");
    assert.equal(config.indexerConfirmations, 0);
    assert.equal(config.port, 3000);
  });

  it("waits for confirmations outside the local chain", () => {
    assert.equal(loadConfig(secrets(), SEPOLIA).indexerConfirmations, 5);
  });

  for (const variable of Object.keys(secrets())) {
    it(`refuses to start outside the local chain without ${variable}`, () => {
      const env = { ...secrets(), [variable]: undefined };

      assert.throws(() => loadConfig(env, SEPOLIA), {
        message: `${variable} is required outside the local chain`,
      });
    });
  }

  it("never puts a key value in the error", () => {
    const invalid = `0x${"f".repeat(64)}`;

    assert.throws(
      () => loadConfig({ ...secrets(), OWNER_PRIVATE_KEY: invalid }, SEPOLIA),
      (error: Error) => {
        assert.match(error.message, /OWNER_PRIVATE_KEY/);
        assert.doesNotMatch(error.message, /ffff/);
        return true;
      },
    );
  });

  it("rejects a number out of range", () => {
    assert.throws(() => loadConfig({ PORT: "70000" }, 31337), /PORT/);
    assert.throws(() => loadConfig({ INDEXER_BLOCK_RANGE: "0" }, 31337), /INDEXER_BLOCK_RANGE/);
  });
});

describe("createLogger", () => {
  it("writes one JSON object per line", () => {
    const lines: string[] = [];

    createLogger((line) => lines.push(line)).error("failed", {
      amount: 5n,
      cause: new Error("boom"),
    });

    assert.equal(lines.length, 1);
    assert.ok(lines[0].endsWith("\n"));
    const { time, ...entry } = JSON.parse(lines[0]);
    assert.ok(time);
    assert.deepEqual(entry, {
      level: "error",
      event: "failed",
      amount: "5",
      cause: { name: "Error", message: "boom" },
    });
  });
});
