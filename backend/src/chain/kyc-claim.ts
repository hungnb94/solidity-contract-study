import { AbiCoder, getBytes, hexlify, keccak256, randomBytes, type Wallet } from "ethers";

export const KYC_TOPIC = 1n;
export const ECDSA_SCHEME = 1;

// Signatures are deterministic, so reused data would reproduce a signature that may
// already be revoked. The data is random and never derived from personal details.
export async function signKycClaim(claimSigner: Wallet, identity: string) {
  const data = hexlify(randomBytes(32));
  const digest = keccak256(
    AbiCoder.defaultAbiCoder().encode(
      ["address", "uint256", "bytes"],
      [identity, KYC_TOPIC, data],
    ),
  );
  const signature = await claimSigner.signMessage(getBytes(digest));
  return { data, signature };
}
