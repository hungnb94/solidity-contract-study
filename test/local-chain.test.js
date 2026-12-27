import { expect } from "chai";
import { fork } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { readDeployment } from "../scripts/lib/deployments.js";
import { startLocalChain } from "../scripts/lib/local-chain.js";

const CHILD_SCRIPT = fileURLToPath(new URL("../scripts/local-chain.js", import.meta.url));
const ROOT = fileURLToPath(new URL("..", import.meta.url));

const askBlockNumber = (url) =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }),
  });

async function isClosed(url) {
  try {
    await askBlockNumber(url);
    return false;
  } catch {
    return true;
  }
}

describe("Local chain", () => {
  const directories = [];
  const temporaryDirectory = async () => {
    const directory = await mkdtemp(join(tmpdir(), "bond-chain-test-"));
    directories.push(directory);
    return directory;
  };

  after(async () => {
    for (const directory of directories) {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("runs two independent chains side by side and closes both", async () => {
    const started = await Promise.allSettled(
      [await temporaryDirectory(), await temporaryDirectory()].map((directory) =>
        startLocalChain({ directory }),
      ),
    );
    const chains = started.filter((result) => result.value).map((result) => result.value);
    try {
      expect(started.map((result) => result.status)).to.deep.equal(["fulfilled", "fulfilled"]);
      const [first, second] = chains;
      expect(first.url).to.not.equal(second.url);

      const { contracts } = await readDeployment(first.deploymentFile);
      expect(await first.connection.ethers.provider.getCode(contracts.token)).to.not.equal("0x");

      const blockOfSecond = await second.connection.ethers.provider.send("eth_blockNumber", []);
      await first.connection.ethers.provider.send("evm_mine", []);
      expect(await second.connection.ethers.provider.send("eth_blockNumber", [])).to.equal(
        blockOfSecond,
      );
    } finally {
      for (const chain of chains) await chain.close();
    }

    for (const chain of chains) expect(await isClosed(chain.url)).to.equal(true);
  });

  it("serves a forked process and stops when the parent disconnects", async () => {
    const child = fork(CHILD_SCRIPT, { cwd: ROOT });
    const exited = once(child, "exit");
    let message;
    try {
      [message] = await Promise.race([
        once(child, "message"),
        exited.then(([code]) => Promise.reject(new Error(`Chain exited early with ${code}`))),
      ]);
      expect((await askBlockNumber(message.url)).ok).to.equal(true);
      expect(existsSync(message.deploymentFile)).to.equal(true);
    } finally {
      if (child.connected) child.disconnect();
      else child.kill();
    }

    const [code] = await exited;
    expect(code).to.equal(0);
    expect(existsSync(message.deploymentFile)).to.equal(false);
  });
});
