import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { AbiCoder, concat, id, Interface } from "ethers";

import { loadAbis } from "../src/chain/artifacts.js";
import { RevertDecoder } from "../src/chain/revert-decoder.js";

const abis = loadAbis(fileURLToPath(new URL("../../artifacts", import.meta.url)));
const decoder = new RevertDecoder(Object.values(abis));

const encodeBuiltin = (signature: string, type: string, value: unknown) =>
  concat([id(signature).slice(0, 10), AbiCoder.defaultAbiCoder().encode([type], [value])]);

describe("RevertDecoder", () => {
  it("decodes Error(string)", () => {
    const data = encodeBuiltin("Error(string)", "string", "Transfer not possible");

    assert.deepEqual(decoder.decode(data), {
      name: "Error",
      args: ["Transfer not possible"],
      message: "Transfer not possible",
    });
  });

  it("decodes Panic(uint256)", () => {
    const data = encodeBuiltin("Panic(uint256)", "uint256", 0x11n);

    assert.deepEqual(decoder.decode(data), {
      name: "Panic",
      args: ["17"],
      message: "Panic(0x11)",
    });
  });

  it("decodes a custom error of a project contract", () => {
    const data = new Interface(abis.BondSale).encodeErrorResult("OfferingLimitExceeded", [
      5n,
      3n,
    ]);

    assert.deepEqual(decoder.decode(data), {
      name: "OfferingLimitExceeded",
      args: ["5", "3"],
      message: "OfferingLimitExceeded(5, 3)",
    });
  });

  it("reports unknown, truncated and missing data with its hex", () => {
    for (const data of ["0xdeadbeef", id("Error(string)").slice(0, 10), "0x"]) {
      assert.deepEqual(decoder.decode(data), {
        name: "UNKNOWN",
        args: [data],
        message: `Unknown revert data: ${data}`,
      });
    }
    assert.equal(decoder.decode(null).name, "UNKNOWN");
  });
});
