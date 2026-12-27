import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { JsonRpcProvider, Wallet } from "ethers";

import { BondService } from "./application/bond-service.js";
import { CouponService } from "./application/coupon-service.js";
import { HolderService } from "./application/holder-service.js";
import { InvestorService } from "./application/investor-service.js";
import { TransactionService } from "./application/transaction-service.js";
import { loadAbis } from "./chain/artifacts.js";
import { createContracts } from "./chain/contracts.js";
import { type Deployment, readDeployment } from "./chain/deployment.js";
import { RevertDecoder } from "./chain/revert-decoder.js";
import { RpcLogSource } from "./chain/rpc-log-source.js";
import type { Signers } from "./chain/signers.js";
import { TxSender } from "./chain/tx-sender.js";
import { type Config, ConfigError, loadConfig, readRpcUrl } from "./config.js";
import { createApp } from "./http/app.js";
import { IndexerLoop } from "./indexer/indexer-loop.js";
import { Indexer } from "./indexer/indexer.js";
import { createLogger, type Logger } from "./logger.js";
import { bindDeployment, openDatabase } from "./persistence/database.js";
import { InvestorRepository } from "./persistence/investor-repository.js";
import { SqliteEventStore } from "./persistence/sqlite-event-store.js";
import { TransactionRepository } from "./persistence/transaction-repository.js";

const LOCAL_POLLING_MS = 200;
const RPC_PROBE_TIMEOUT_MS = 10_000;

export interface Runtime {
  config: Config;
  signers: Signers;
  txSender: TxSender;
  start(): Promise<{ port: number }>;
  close(): Promise<void>;
}

export async function createRuntime(
  env: Record<string, string | undefined>,
  logger: Logger = createLogger(),
): Promise<Runtime> {
  const rpcUrl = readRpcUrl(env);
  const chainId = await fetchChainId(rpcUrl);
  const config = loadConfig(env, chainId);
  const deployment = readDeployment(config.deploymentFile);
  if (deployment.chainId !== chainId) {
    throw new ConfigError(
      `DEPLOYMENT_FILE is for chain ${deployment.chainId}, but RPC_URL serves chain ${chainId}`,
    );
  }

  const provider = new JsonRpcProvider(rpcUrl, chainId, {
    staticNetwork: true,
    cacheTimeout: -1,
  });
  if (config.isLocal) provider.pollingInterval = LOCAL_POLLING_MS;

  try {
    const signers = createSigners(config, deployment, provider);
    const abis = loadAbis(config.artifactsDir);
    const contracts = createContracts(deployment, abis, provider);

    const startBlock = await provider.getBlock(deployment.deploymentBlock);
    if (!startBlock?.hash) {
      throw new ConfigError("The block of DEPLOYMENT_FILE is not on this chain: deploy again");
    }
    const database = openDatabase(config.databasePath);
    try {
      bindDeployment(database, {
        chainId,
        token: deployment.contracts.token,
        startBlockHash: startBlock.hash,
      });
    } catch (error) {
      database.close();
      throw error;
    }

    const decoder = new RevertDecoder(Object.values(abis));
    const transactions = new TransactionRepository(database);
    const txSender = new TxSender({ provider, transactions, decoder });

    const store = new SqliteEventStore(database);
    const indexer = new Indexer({
      source: new RpcLogSource(provider, contracts),
      store,
      startBlock: deployment.deploymentBlock,
      confirmations: config.indexerConfirmations,
      blockRange: config.indexerBlockRange,
    });
    const indexerLoop = new IndexerLoop(indexer, config.indexerPollMs, logger);

    const services = {
      bond: new BondService(contracts, chainId),
      coupons: new CouponService({ provider, contracts, signers, txSender, store }),
      holders: new HolderService(store, contracts, logger),
      investors: new InvestorService({
        contracts,
        signers,
        txSender,
        investors: new InvestorRepository(database),
      }),
      transactions: new TransactionService(provider, transactions, decoder),
    };
    const app = createApp({ apiKey: config.apiKey, logger, services });
    let server: Server | undefined;

    return {
      config,
      signers,
      txSender,
      async start() {
        server = app.listen(config.port, "127.0.0.1");
        await once(server, "listening");
        indexerLoop.start();
        return { port: (server.address() as AddressInfo).port };
      },
      async close() {
        // Closing first refuses new requests while the indexer finishes its current range.
        const closed = server?.listening
          ? new Promise((resolve) => server?.close(resolve))
          : undefined;
        await indexerLoop.stop();
        await closed;
        provider.destroy();
        database.close();
      },
    };
  } catch (error) {
    provider.destroy();
    throw error;
  }
}

function createSigners(
  config: Config,
  deployment: Deployment,
  provider: JsonRpcProvider,
): Signers {
  const signer = (variable: string, key: string, role: "owner" | "agent" | "claimSigner") => {
    const wallet = new Wallet(key, provider);
    if (wallet.address !== deployment.roles[role]) {
      throw new ConfigError(`${variable} does not match the ${role} in DEPLOYMENT_FILE`);
    }
    return wallet;
  };

  return {
    owner: signer("OWNER_PRIVATE_KEY", config.ownerPrivateKey, "owner"),
    agent: signer("AGENT_PRIVATE_KEY", config.agentPrivateKey, "agent"),
    claimSigner: signer("CLAIM_SIGNER_PRIVATE_KEY", config.claimSignerPrivateKey, "claimSigner"),
  };
}

// A provider keeps retrying an unreachable node, so fail fast here instead.
async function fetchChainId(rpcUrl: string): Promise<number> {
  try {
    const response = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      signal: AbortSignal.timeout(RPC_PROBE_TIMEOUT_MS),
    });
    const { result } = (await response.json()) as { result?: string };
    const chainId = Number(result);
    if (!Number.isInteger(chainId)) throw new Error("No chain id in the response");
    return chainId;
  } catch {
    throw new ConfigError("Cannot read the chain id: check RPC_URL");
  }
}
