import type { Wallet } from "ethers";

export interface Signers {
  owner: Wallet;
  agent: Wallet;
  claimSigner: Wallet;
}
