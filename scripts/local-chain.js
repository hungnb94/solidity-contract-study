import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { startLocalChain } from "./lib/local-chain.js";

if (!process.send) {
  console.error("local-chain.js must be forked with an IPC channel");
  process.exit(1);
}

const disconnected = new Promise((resolve) => process.once("disconnect", resolve));
const directory = await mkdtemp(join(tmpdir(), "bond-chain-"));
let chain;
try {
  chain = await startLocalChain({ directory });
  if (process.connected) {
    process.send({ url: chain.url, deploymentFile: chain.deploymentFile });
    await disconnected;
  }
} finally {
  await chain?.close();
  await rm(directory, { recursive: true, force: true });
}
process.exit(0);
