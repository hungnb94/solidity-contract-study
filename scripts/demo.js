import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

import { readDeployment } from "./lib/deployments.js";
import { startLocalChain } from "./lib/local-chain.js";
import { upgradeCouponDistributor } from "./lib/upgrade-coupon.js";

const BACKEND_DIR = fileURLToPath(new URL("../backend", import.meta.url));
const ARTIFACTS_DIR = fileURLToPath(new URL("../artifacts", import.meta.url));
const TOTAL_STEPS = 8;
const START_TIMEOUT_MS = 30_000;
const INDEX_TIMEOUT_MS = 30_000;
const STOP_TIMEOUT_MS = 5_000;
const COUNTRY = 704;
const COUPON_PER_BOND = 5_000_000n;
const INVESTOR_CASH = 10_000_000_000n;
const FAILING_GAS_LIMIT = 1_000_000;
// Variables of the caller's shell that would point the backend somewhere else.
const BACKEND_VARIABLES = [
  "OWNER_PRIVATE_KEY",
  "AGENT_PRIVATE_KEY",
  "CLAIM_SIGNER_PRIVATE_KEY",
  "INDEXER_CONFIRMATIONS",
  "INDEXER_BLOCK_RANGE",
  "INDEXER_POLL_MS",
];

const apiKey = randomUUID();
let directory;
let chain;
let backend;
let cleaning;

async function startBackend() {
  const env = {
    ...process.env,
    RPC_URL: chain.url,
    DEPLOYMENT_FILE: chain.deploymentFile,
    ARTIFACTS_DIR,
    DATABASE_PATH: join(directory, "bond.sqlite"),
    PORT: "0",
    API_KEY: apiKey,
  };
  for (const variable of BACKEND_VARIABLES) delete env[variable];
  // A backend started after a signal cleanup began would be left running.
  if (cleaning) throw new Error("The demo is stopping");

  const child = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], {
    cwd: BACKEND_DIR,
    env,
    stdio: ["ignore", "pipe", "inherit"],
  });
  backend = { child };

  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The backend did not start")), START_TIMEOUT_MS);
    const fail = (error) => {
      clearTimeout(timer);
      reject(error);
    };
    child.once("error", fail);
    child.once("exit", (code) => fail(new Error(`The backend exited with code ${code}`)));
    createInterface({ input: child.stdout }).on("line", (line) => {
      const entry = parseLog(line);
      if (entry?.level === "error") console.error(line);
      if (entry?.event !== "listening") return;
      clearTimeout(timer);
      resolve(entry.port);
    });
  });
  backend.url = `http://127.0.0.1:${port}`;
}

function parseLog(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

// Only ever signals the process started above.
async function stopBackend() {
  const child = backend?.child;
  backend = undefined;
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  const killer = setTimeout(() => child.kill("SIGKILL"), STOP_TIMEOUT_MS);
  child.kill("SIGTERM");
  await exited;
  clearTimeout(killer);
}

function cleanUp() {
  cleaning ??= (async () => {
    try {
      await stopBackend();
    } finally {
      try {
        await chain?.close();
      } finally {
        if (directory) await rm(directory, { recursive: true, force: true });
      }
    }
  })();
  return cleaning;
}

async function api(method, path, body) {
  const response = await fetch(`${backend.url}${path}`, {
    method,
    headers: { "content-type": "application/json", "x-api-key": apiKey },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const content = await response.json();
  assert.ok(response.ok, `${method} ${path}: ${response.status} ${JSON.stringify(content)}`);
  return content;
}

async function waitForHolders(block) {
  const deadline = Date.now() + INDEX_TIMEOUT_MS;
  for (;;) {
    const holders = await api("GET", "/holders");
    if (holders.indexedBlock >= block) return holders;
    assert.ok(Date.now() < deadline, `The indexer did not reach block ${block}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const send = async (transaction) => (await transaction).wait();

async function expectRevert(promise, reason) {
  try {
    await promise;
  } catch (error) {
    assert.match(error.message, reason);
    return;
  }
  assert.fail(`Expected a revert: ${reason}`);
}

async function step(number, title, action) {
  console.log(`[${number}/${TOTAL_STEPS}] ${title}`);
  const detail = await action();
  console.log(`[${number}/${TOTAL_STEPS}] OK: ${detail}`);
}

async function run() {
  directory = await mkdtemp(join(tmpdir(), "bond-demo-"));
  chain = await startLocalChain({ directory });
  await startBackend();

  const { ethers } = chain.connection;
  const { contracts: addresses } = await readDeployment(chain.deploymentFile);
  const [owner, , , alice, bob] = await ethers.getSigners();
  const token = await ethers.getContractAt("Token", addresses.token);
  const usd = await ethers.getContractAt("MockUSD", addresses.mockUSD);
  const sale = await ethers.getContractAt("BondSale", addresses.bondSale);
  const identityRegistry = await ethers.getContractAt(
    "IdentityRegistry",
    addresses.identityRegistry,
  );
  const distributor = await ethers.getContractAt(
    "CouponDistributorV2",
    addresses.couponDistributor,
  );

  async function approveKyc(investor) {
    await api("POST", "/investors", { wallet: investor.address, country: COUNTRY });
    const { call } = await api("POST", `/investors/${investor.address}/kyc/approve`);
    // The investor signs and sends the claim: the backend never holds this key.
    await send(investor.sendTransaction({ to: call.to, data: call.data }));
    assert.equal(await identityRegistry.isVerified(investor.address), true);
  }

  async function assertBalances(aliceBonds, bobBonds) {
    assert.equal(await token.balanceOf(alice.address), aliceBonds);
    assert.equal(await token.balanceOf(bob.address), bobBonds);
  }

  await step(1, "A buys without KYC, is approved, then buys 100 bonds", async () => {
    const cost = 100n * (await sale.price());
    await send(usd.connect(owner).mint(alice.address, INVESTOR_CASH));
    await send(usd.connect(alice).approve(addresses.bondSale, cost));
    await expectRevert(sale.connect(alice).buy.staticCall(100n), /Identity is not verified/);
    assert.equal(await usd.balanceOf(alice.address), INVESTOR_CASH);

    await approveKyc(alice);
    await send(sale.connect(alice).buy(100n));
    assert.equal(await usd.balanceOf(alice.address), INVESTOR_CASH - cost);
    await assertBalances(100n, 0n);
    return "refused without KYC with mUSD unchanged; A holds 100 bonds";
  });

  await step(2, "A sends 40 bonds to B, who has no KYC", async () => {
    // A manual gas limit puts the failing transaction on chain instead of
    // stopping at gas estimation.
    const sent = await token
      .connect(alice)
      .transfer(bob.address, 40n, { gasLimit: FAILING_GAS_LIMIT });
    await sent.wait().catch(() => {});
    const receipt = await ethers.provider.getTransactionReceipt(sent.hash);
    assert.equal(receipt.status, 0);
    const reported = await api("GET", `/transactions/${sent.hash}`);
    assert.equal(reported.status, "FAILED");
    assert.equal(reported.error, "Transfer not possible");
    await assertBalances(100n, 0n);
    console.log("      Tenderly was not run: the reason comes from the backend decoder.");
    return `${sent.hash} failed with "${reported.error}"`;
  });

  await step(3, "B is approved and receives the 40 bonds", async () => {
    await approveKyc(bob);
    await send(token.connect(alice).transfer(bob.address, 40n));
    await assertBalances(60n, 40n);
    return "A holds 60, B holds 40";
  });

  let recordBlock;
  await step(4, "Take the record block, then A sends the other 60 to B", async () => {
    recordBlock = await ethers.provider.getBlockNumber();
    await send(token.connect(alice).transfer(bob.address, 60n));
    await assertBalances(0n, 100n);
    return `record block ${recordBlock}; A holds 0, B holds 100`;
  });

  await step(5, "Declare a coupon of 5 mUSD per bond and claim it", async () => {
    const coupon = await api("POST", "/coupons", {
      recordBlock,
      amountPerBond: String(COUPON_PER_BOND),
    });
    assert.equal(coupon.totalAmount, "500000000");

    const paid = [];
    for (const [investor, expected] of [
      [alice, 300_000_000n],
      [bob, 200_000_000n],
    ]) {
      const before = await usd.balanceOf(investor.address);
      await send(distributor.connect(investor).claim(coupon.id));
      const amount = (await usd.balanceOf(investor.address)) - before;
      assert.equal(amount, expected);
      paid.push(amount / 1_000_000n);
    }
    return `funded 500 mUSD; A received ${paid[0]}, B received ${paid[1]}`;
  });

  await step(6, "Upgrade CouponDistributor to V2", async () => {
    const before = await distributor.couponAt(0);
    const { upgraded } = await upgradeCouponDistributor({
      connection: chain.connection,
      deploymentFile: chain.deploymentFile,
    });
    assert.equal(upgraded, true);
    assert.equal(await distributor.version(), 2n);
    assert.equal(await distributor.couponCount(), 1n);
    assert.deepEqual([...(await distributor.couponAt(0))], [...before]);
    assert.equal(await distributor.claimed(0, alice.address), true);
    assert.equal(await distributor.claimed(0, bob.address), true);
    return "version 2; the coupon and both claims are unchanged";
  });

  await step(7, "Stop the indexer, move bonds, start it again", async () => {
    await stopBackend();
    await send(token.connect(bob).transfer(alice.address, 10n));
    await startBackend();
    const indexed = await waitForHolders(await ethers.provider.getBlockNumber());
    assert.equal(indexed.reconciled, true);
    assert.equal(indexed.totalSupply, String(await token.totalSupply()));
    assert.equal(indexed.holders.length, 2);
    for (const { wallet, balance } of indexed.holders) {
      assert.equal(balance, String(await token.balanceOf(wallet)));
    }
    await assertBalances(10n, 90n);
    return "GET /holders matches the chain: A 10, B 90";
  });

  await step(8, "Revoke the KYC of B, then A sends 1 bond to B", async () => {
    await api("POST", `/investors/${bob.address}/kyc/revoke`);
    assert.equal(await identityRegistry.isVerified(bob.address), false);
    await expectRevert(
      token.connect(alice).transfer.staticCall(bob.address, 1n),
      /Transfer not possible/,
    );
    await assertBalances(10n, 90n);
    return "B is no longer verified and cannot receive bonds";
  });
}

if (!existsSync(join(BACKEND_DIR, "node_modules"))) {
  console.error("Install the backend first: npm --prefix backend install");
  process.exit(1);
}

for (const [signal, exitCode] of [
  ["SIGINT", 130],
  ["SIGTERM", 143],
]) {
  process.once(signal, () => {
    cleanUp().finally(() => process.exit(exitCode));
  });
}

try {
  await run();
  console.log("Demo finished: all 8 steps passed.");
} catch (error) {
  console.error(`Demo failed: ${error.stack ?? error}`);
  process.exitCode = 1;
} finally {
  await cleanUp();
}
process.exit();
