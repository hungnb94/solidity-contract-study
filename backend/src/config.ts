import { HDNodeWallet, Wallet } from "ethers";

export const LOCAL_CHAIN_ID = 31337;

const HARDHAT_TEST_MNEMONIC = "test test test test test test test test test test test junk";
const DEFAULT_RPC_URL = "http://127.0.0.1:8545";

export interface Config {
  chainId: number;
  isLocal: boolean;
  rpcUrl: string;
  deploymentFile: string;
  artifactsDir: string;
  databasePath: string;
  port: number;
  apiKey: string;
  ownerPrivateKey: string;
  agentPrivateKey: string;
  claimSignerPrivateKey: string;
  indexerConfirmations: number;
  indexerBlockRange: number;
  indexerPollMs: number;
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

type Env = Record<string, string | undefined>;

export function readRpcUrl(env: Env): string {
  return env.RPC_URL || DEFAULT_RPC_URL;
}

export function loadConfig(env: Env, chainId: number): Config {
  const isLocal = chainId === LOCAL_CHAIN_ID;

  const secret = (variable: string, localDefault: () => string): string => {
    const value = env[variable];
    if (value) return value;
    if (isLocal) return localDefault();
    throw new ConfigError(`${variable} is required outside the local chain`);
  };

  const privateKey = (variable: string, accountIndex: number): string => {
    const key = secret(variable, () => hardhatTestKey(accountIndex));
    try {
      return new Wallet(key).privateKey;
    } catch {
      throw new ConfigError(`${variable} is not a valid private key`);
    }
  };

  const integer = (variable: string, fallback: number, min: number, max: number): number => {
    const value = env[variable];
    if (!value) return fallback;
    const parsed = Number(value);
    if (!/^\d+$/.test(value) || parsed < min || parsed > max) {
      throw new ConfigError(`${variable} must be an integer from ${min} to ${max}`);
    }
    return parsed;
  };

  return {
    chainId,
    isLocal,
    rpcUrl: readRpcUrl(env),
    deploymentFile: env.DEPLOYMENT_FILE || "../deployments/localhost.json",
    artifactsDir: env.ARTIFACTS_DIR || "../artifacts",
    databasePath: env.DATABASE_PATH || "data/bond.sqlite",
    port: integer("PORT", 3000, 0, 65_535),
    apiKey: secret("API_KEY", () => "local-dev-key"),
    ownerPrivateKey: privateKey("OWNER_PRIVATE_KEY", 0),
    agentPrivateKey: privateKey("AGENT_PRIVATE_KEY", 1),
    claimSignerPrivateKey: privateKey("CLAIM_SIGNER_PRIVATE_KEY", 2),
    indexerConfirmations: integer("INDEXER_CONFIRMATIONS", isLocal ? 0 : 5, 0, 1_000),
    indexerBlockRange: integer("INDEXER_BLOCK_RANGE", 500, 1, 100_000),
    indexerPollMs: integer("INDEXER_POLL_MS", 500, 10, 3_600_000),
  };
}

function hardhatTestKey(accountIndex: number): string {
  const path = `m/44'/60'/0'/0/${accountIndex}`;
  return HDNodeWallet.fromPhrase(HARDHAT_TEST_MNEMONIC, undefined, path).privateKey;
}
