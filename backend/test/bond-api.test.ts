import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Wallet } from "ethers";

import { type TestApi, startApi } from "./support/api.js";
import { type TestChain, startChain } from "./support/chain.js";

describe("bond API", () => {
  let chain: TestChain;
  let api: TestApi;

  before(async () => {
    chain = await startChain();
    api = await startApi(chain);
  });

  after(async () => {
    await api?.stop();
    await chain?.stop();
  });

  it("returns the bond as it is on chain", async () => {
    const { status, body } = await api.request("GET", "/bond", { apiKey: null });

    assert.equal(status, 200);
    assert.deepEqual(body, {
      address: chain.deployment.contracts.token,
      name: "Bond",
      symbol: "BND",
      decimals: 0,
      totalSupply: "0",
      paused: false,
      price: "100000000",
      maxSupply: "1000",
      chainId: 31337,
    });
  });

  it("requires the API key for every POST", async () => {
    for (const apiKey of [null, "wrong-key"]) {
      const { status, body } = await api.request("POST", "/bond", { apiKey, rawBody: "{" });

      assert.equal(status, 401);
      assert.equal(body.error.code, "UNAUTHORIZED");
    }
  });

  it("answers 404 for an unknown route", async () => {
    for (const method of ["GET", "POST"] as const) {
      const { status, body } = await api.request(method, "/nothing");

      assert.equal(status, 404);
      assert.equal(body.error.code, "NOT_FOUND");
    }
  });

  it("answers 400 for a body that is not JSON", async () => {
    const { status } = await api.request("POST", "/bond", { rawBody: "{" });

    assert.equal(status, 400);
  });

  it("refuses to start with a key that does not hold the role", async () => {
    await assert.rejects(
      startApi(chain, { AGENT_PRIVATE_KEY: Wallet.createRandom().privateKey }),
      /AGENT_PRIVATE_KEY does not match the agent/,
    );
  });
});
