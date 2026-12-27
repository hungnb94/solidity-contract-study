import { readFileSync } from "node:fs";

import { getAddress, isAddress } from "ethers";
import { z } from "zod";

const address = z
  .string()
  .refine((value) => isAddress(value), "not an address")
  .transform((value) => getAddress(value));

const deploymentSchema = z.object({
  network: z.string(),
  chainId: z.number().int().positive(),
  deploymentBlock: z.number().int().nonnegative(),
  roles: z.object({ owner: address, agent: address, claimSigner: address, treasury: address }),
  contracts: z.object({
    mockUSD: address,
    balanceHistoryModule: address,
    token: address,
    identityRegistry: address,
    compliance: address,
    idFactory: address,
    claimIssuer: address,
    bondSale: address,
    couponDistributor: address,
  }),
});

export type Deployment = z.infer<typeof deploymentSchema>;

export function readDeployment(file: string): Deployment {
  let content: unknown;
  try {
    content = JSON.parse(readFileSync(file, "utf8"));
  } catch (cause) {
    throw new Error(`Cannot read the deployment file ${file}: run the deploy script first`, {
      cause,
    });
  }
  return deploymentSchema.parse(content);
}
