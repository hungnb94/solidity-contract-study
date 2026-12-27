import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";

import { TransactionFailedError, TransactionPendingError } from "../src/chain/tx-sender.js";
import { createApp, type Services } from "../src/http/app.js";
import { createLogger } from "../src/logger.js";

const HASH = `0x${"ab".repeat(32)}`;
const API_KEY = "test-api-key";

async function request(services: object, path: string, body?: unknown) {
  const logger = createLogger(() => {});
  const app = createApp({ apiKey: API_KEY, logger, services: services as Services });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", "x-api-key": API_KEY },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: (await response.json()) as any };
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

const declaring = (error: Error) => ({ coupons: { declare: () => Promise.reject(error) } });
const declare = (error: Error) =>
  request(declaring(error), "/coupons", { recordBlock: 1, amountPerBond: "1" });

describe("Error handler", () => {
  it("answers 202 with the purpose of the pending transaction", async () => {
    const { status, body } = await declare(
      new TransactionPendingError(HASH, "approve-coupon-funding"),
    );

    assert.equal(status, 202);
    assert.deepEqual(body, { hash: HASH, status: "PENDING", purpose: "approve-coupon-funding" });
  });

  it("answers 400 for a URL parameter with broken percent-encoding", async () => {
    for (const [path, body] of [
      ["/coupons/%zz"],
      ["/transactions/%zz"],
      ["/investors/%zz/kyc/approve", {}],
    ] as const) {
      const response = await request({}, path, body);

      assert.equal(response.status, 400, path);
      assert.equal(response.body.error.code, "INVALID_INPUT");
    }
  });

  it("answers 502 with the reason of a failed transaction", async () => {
    const { status, body } = await declare(new TransactionFailedError(HASH, "out of gas"));

    assert.equal(status, 502);
    assert.equal(body.error.code, "TRANSACTION_FAILED");
    assert.deepEqual(body.error.details, { hash: HASH, reason: "out of gas" });
  });
});
