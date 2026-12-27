import { Contract, type ContractRunner } from "ethers";

import type { ContractAbis } from "./artifacts.js";
import type { Deployment } from "./deployment.js";

export type Contracts = ReturnType<typeof createContracts>;

export function createContracts(
  { contracts }: Deployment,
  abis: ContractAbis,
  runner: ContractRunner,
) {
  const at = (address: string, abi: ContractAbis[keyof ContractAbis]) =>
    new Contract(address, abi, runner);

  return {
    mockUSD: at(contracts.mockUSD, abis.MockUSD),
    balanceHistoryModule: at(contracts.balanceHistoryModule, abis.BalanceHistoryModule),
    token: at(contracts.token, abis.Token),
    identityRegistry: at(contracts.identityRegistry, abis.IdentityRegistry),
    compliance: at(contracts.compliance, abis.ModularCompliance),
    idFactory: at(contracts.idFactory, abis.IdFactory),
    claimIssuer: at(contracts.claimIssuer, abis.ClaimIssuer),
    bondSale: at(contracts.bondSale, abis.BondSale),
    // The V2 ABI contains everything V1 has, so it works before and after the upgrade.
    couponDistributor: at(contracts.couponDistributor, abis.CouponDistributorV2),
    identityAt: (address: string) => at(address, abis.Identity),
  };
}
