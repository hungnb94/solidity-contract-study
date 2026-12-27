import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { readDeployment } from "./lib/deployments.js";
import { approveInvestor } from "./lib/kyc.js";
import { startLocalChain } from "./lib/local-chain.js";

const DOCS_DIR = fileURLToPath(new URL("../docs", import.meta.url));
const TRACE_FILE = join(DOCS_DIR, "debug-case-trace.json");
const GAS_LIMIT = 1_000_000;
const CONTRACT_NAMES = {
  token: "Token",
  identityRegistry: "IdentityRegistry",
  compliance: "ModularCompliance",
  idFactory: "IdFactory",
  claimIssuer: "ClaimIssuer",
  balanceHistoryModule: "BalanceHistoryModule",
};

async function traceFailedTransfer(chain) {
  const { ethers } = chain.connection;
  const { contracts: addresses } = await readDeployment(chain.deploymentFile);
  const [owner, agent, claimSigner, alice, bob] = await ethers.getSigners();

  const contracts = {};
  for (const [key, name] of Object.entries(CONTRACT_NAMES)) {
    contracts[key] = await ethers.getContractAt(name, addresses[key]);
  }
  const { token } = contracts;

  await approveInvestor({ ethers, ...contracts, owner, agent, claimSigner, investor: alice });
  await (await token.connect(agent).mint(alice.address, 100n)).wait();

  // A manual gas limit puts the failing transaction on chain instead of stopping at
  // gas estimation.
  const sent = await token.connect(alice).transfer(bob.address, 40n, { gasLimit: GAS_LIMIT });
  await sent.wait().catch(() => {});
  const receipt = await ethers.provider.getTransactionReceipt(sent.hash);
  if (receipt.status !== 0) throw new Error(`Expected ${sent.hash} to fail`);

  const trace = await ethers.provider.send("debug_traceTransaction", [
    sent.hash,
    { tracer: "callTracer" },
  ]);

  const names = new Map(
    Object.entries(addresses).map(([key, address]) => [address.toLowerCase(), key]),
  );
  names.set(alice.address.toLowerCase(), "investorA");
  names.set(bob.address.toLowerCase(), "investorB");

  return {
    hash: sent.hash,
    block: receipt.blockNumber,
    status: receipt.status,
    gasLimit: String(sent.gasLimit),
    gasUsed: String(receipt.gasUsed),
    from: alice.address,
    to: addresses.token,
    calldata: sent.data,
    decodedCall: `transfer(${bob.address}, 40)`,
    revertReason: decodeReason(ethers, trace.output),
    wallets: { investorA: alice.address, investorB: bob.address },
    investorBIsVerified: await contracts.identityRegistry.isVerified(bob.address),
    callTree: await describeCall(ethers, trace, names),
  };
}

function decodeReason(ethers, output) {
  const errorSelector = ethers.id("Error(string)").slice(0, 10);
  if (!output?.startsWith(errorSelector)) return output ?? "0x";
  return ethers.AbiCoder.defaultAbiCoder().decode(["string"], `0x${output.slice(10)}`)[0];
}

// Proxies delegate to implementations, so a selector is looked up in every known ABI.
async function functionName(ethers, input) {
  const names = [
    "Token",
    "IdentityRegistry",
    "IdentityRegistryStorage",
    "ModularCompliance",
    "BalanceHistoryModule",
    "Identity",
    "ClaimIssuer",
    "ClaimTopicsRegistry",
    "TrustedIssuersRegistry",
    "@onchain-id/solidity/contracts/proxy/ImplementationAuthority.sol:ImplementationAuthority",
    "TREXImplementationAuthority",
  ];
  for (const name of names) {
    const { interface: abi } = await ethers.getContractFactory(name);
    const found = abi.getFunction((input ?? "0x").slice(0, 10));
    if (found) return found.format("sighash");
  }
  return null;
}

async function describeCall(ethers, call, names) {
  const calls = [];
  for (const child of call.calls ?? []) {
    calls.push(await describeCall(ethers, child, names));
  }
  return {
    type: call.type,
    to: call.to,
    contract: names.get(call.to?.toLowerCase()) ?? null,
    function: await functionName(ethers, call.input),
    output: call.output,
    gasUsed: call.gasUsed,
    ...(call.error ? { error: call.error } : {}),
    ...(calls.length ? { calls } : {}),
  };
}

const directory = await mkdtemp(join(tmpdir(), "bond-debug-"));
let chain;
try {
  chain = await startLocalChain({ directory });
  const report = `${JSON.stringify(await traceFailedTransfer(chain), null, 2)}\n`;
  await mkdir(DOCS_DIR, { recursive: true });
  await writeFile(TRACE_FILE, report);
  process.stdout.write(report);
} finally {
  await chain?.close();
  await rm(directory, { recursive: true, force: true });
}
process.exit();
