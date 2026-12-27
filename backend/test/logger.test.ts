import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { makeError } from "ethers";

import { createLogger } from "../src/logger.js";

describe("Logger", () => {
  const logged = (error: Error) => {
    const lines: string[] = [];
    createLogger((line) => lines.push(line)).error("startup_failed", { error });
    return lines.join("");
  };

  it("leaves the request URL of an ethers error out of the log", () => {
    const error = makeError("server response 401 Unauthorized", "SERVER_ERROR", {
      info: { requestUrl: "https://rpc.example/v3/secret-key" },
    } as never);
    assert.match(error.message, /secret-key/);

    const line = logged(error);

    assert.ok(!line.includes("secret-key"), line);
    assert.match(line, /server response 401 Unauthorized/);
  });

  it("logs the message of an ordinary error", () => {
    assert.match(logged(new Error("The disk is full")), /The disk is full/);
  });
});
