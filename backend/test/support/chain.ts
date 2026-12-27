import { fork } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { HDNodeWallet, JsonRpcProvider, Wallet, type ContractRunner } from "ethers";

import { loadAbis } from "../../src/chain/artifacts.js";
import { createContracts } from "../../src/chain/contracts.js";
import { type Deployment, readDeployment } from "../../src/chain/deployment.js";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const MNEMONIC = "test test test test test test test test test test test junk";
const START_TIMEOUT_MS = 90_000;
const STOP_TIMEOUT_MS = 10_000;

export const ARTIFACTS_DIR = join(ROOT, "artifacts");

export const ACCOUNTS = { owner: 0, agent: 1, claimSigner: 2, alice: 3, bob: 4, carol: 5, dave: 6 };

export type TestChain = Awaited<ReturnType<typeof startChain>>;

export async function startChain() {
  const child = fork(join(ROOT, "scripts/local-chain.js"), {
    cwd: ROOT,
    execArgv: [],
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  let errors = "";
  child.stderr?.on("data", (chunk) => {
    errors = (errors + chunk).slice(-4_000);
  });
  const exited = once(child, "exit");

  const stopProcess = async () => {
    if (child.connected) child.disconnect();
    const killer = setTimeout(() => child.kill("SIGKILL"), STOP_TIMEOUT_MS);
    await exited;
    clearTimeout(killer);
  };

  const starting = setTimeout(() => child.kill("SIGKILL"), START_TIMEOUT_MS);
  const [message] = await Promise.race([
    once(child, "message"),
    exited.then(() => Promise.reject(new Error(`The local chain did not start: ${errors}`))),
  ]).finally(() => clearTimeout(starting));
  const { url, deploymentFile } = message as { url: string; deploymentFile: string };

  let deployment: Deployment;
  try {
    deployment = readDeployment(deploymentFile);
  } catch (error) {
    await stopProcess();
    throw error;
  }
  const provider = new JsonRpcProvider(url, deployment.chainId, {
    staticNetwork: true,
    cacheTimeout: -1,
  });
  provider.pollingInterval = 100;
  const abis = loadAbis(ARTIFACTS_DIR);

  return {
    url,
    deploymentFile,
    deployment,
    provider,
    abis,
    wallet(account: keyof typeof ACCOUNTS): Wallet {
      const path = `m/44'/60'/0'/0/${ACCOUNTS[account]}`;
      const { privateKey } = HDNodeWallet.fromPhrase(MNEMONIC, undefined, path);
      return new Wallet(privateKey, provider);
    },
    contracts(runner: ContractRunner = provider) {
      return createContracts(deployment, abis, runner);
    },
    async stop() {
      provider.destroy();
      await stopProcess();
    },
  };
}

export async function mintBonds(chain: TestChain, to: string, amount: bigint) {
  await (await chain.contracts(chain.wallet("agent")).token.mint(to, amount)).wait();
}

export async function transferBonds(chain: TestChain, from: Wallet, to: string, amount: bigint) {
  await (await chain.contracts(from).token.transfer(to, amount)).wait();
}
