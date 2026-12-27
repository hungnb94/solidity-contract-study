import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { InterfaceAbi } from "ethers";

const TREX = "@tokenysolutions/t-rex/contracts";
const OID = "@onchain-id/solidity/contracts";

const SOURCES = {
  MockUSD: "contracts/MockUSD.sol",
  BalanceHistoryModule: "contracts/BalanceHistoryModule.sol",
  BondSale: "contracts/BondSale.sol",
  CouponDistributorV2: "contracts/CouponDistributorV2.sol",
  Token: `${TREX}/token/Token.sol`,
  IdentityRegistry: `${TREX}/registry/implementation/IdentityRegistry.sol`,
  ModularCompliance: `${TREX}/compliance/modular/ModularCompliance.sol`,
  IdFactory: `${OID}/factory/IdFactory.sol`,
  ClaimIssuer: `${OID}/ClaimIssuer.sol`,
  Identity: `${OID}/Identity.sol`,
};

export type ContractName = keyof typeof SOURCES;
export type ContractAbis = Record<ContractName, InterfaceAbi>;

export function loadAbis(artifactsDir: string): ContractAbis {
  const entries = Object.entries(SOURCES).map(([name, source]) => {
    const file = join(artifactsDir, source, `${name}.json`);
    try {
      return [name, JSON.parse(readFileSync(file, "utf8")).abi];
    } catch (cause) {
      throw new Error(`Cannot read the ABI of ${name}: run "npm run build" first`, { cause });
    }
  });
  return Object.fromEntries(entries) as ContractAbis;
}
