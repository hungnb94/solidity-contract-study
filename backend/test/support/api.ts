import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Wallet } from "ethers";

import { createLogger } from "../../src/logger.js";
import { createRuntime } from "../../src/runtime.js";
import { ARTIFACTS_DIR, type TestChain } from "./chain.js";

export const API_KEY = "test-api-key";

export interface RequestOptions {
  body?: unknown;
  rawBody?: string;
  apiKey?: string | null;
}

export type TestApi = Awaited<ReturnType<typeof startApi>>;

export async function startApi(chain: TestChain, overrides: Record<string, string> = {}) {
  const directory = await mkdtemp(join(tmpdir(), "bond-api-"));
  const env = {
    RPC_URL: chain.url,
    DEPLOYMENT_FILE: chain.deploymentFile,
    ARTIFACTS_DIR,
    DATABASE_PATH: join(directory, "bond.sqlite"),
    PORT: "0",
    API_KEY,
    ...overrides,
  };
  const remove = () => rm(directory, { recursive: true, force: true });

  let runtime: Awaited<ReturnType<typeof createRuntime>> | undefined;
  let port: number;
  try {
    runtime = await createRuntime(env, createLogger(() => {}));
    ({ port } = await runtime.start());
  } catch (error) {
    await runtime?.close();
    await remove();
    throw error;
  }
  const started = runtime;

  return {
    databasePath: env.DATABASE_PATH,
    async request(method: "GET" | "POST", path: string, options: RequestOptions = {}) {
      const { body, rawBody, apiKey = API_KEY } = options;
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (apiKey !== null) headers["x-api-key"] = apiKey;
      const response = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        headers,
        body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)),
      });
      return { status: response.status, body: (await response.json()) as any };
    },
    async stop() {
      await started.close();
      await remove();
    },
  };
}

export async function approveKyc(api: TestApi, investor: Wallet) {
  const created = await api.request("POST", "/investors", {
    body: { wallet: investor.address, country: 704 },
  });
  assert.ok(created.status === 200 || created.status === 201, JSON.stringify(created.body));
  const approved = await api.request("POST", `/investors/${investor.address}/kyc/approve`);
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  const { to, data } = approved.body.call;
  await (await investor.sendTransaction({ to, data })).wait();
}

export async function waitForHolders(api: TestApi, block: number) {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const { body } = await api.request("GET", "/holders");
    if (body.indexedBlock >= block) return body;
    assert.ok(Date.now() < deadline, `The indexer did not reach block ${block}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
