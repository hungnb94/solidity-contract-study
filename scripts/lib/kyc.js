import { KYC_TOPIC } from "./trex.js";

const ECDSA_SCHEME = 1;
const DEFAULT_COUNTRY = 704;

const send = async (transaction) => (await transaction).wait();

export async function createIdentity({ ethers, idFactory, owner, wallet }) {
  let identityAddress = await idFactory.getIdentity(wallet);
  if (identityAddress === ethers.ZeroAddress) {
    await send(idFactory.connect(owner).createIdentity(wallet, wallet));
    identityAddress = await idFactory.getIdentity(wallet);
  }
  return ethers.getContractAt("Identity", identityAddress);
}

// The data must be fresh on every call: signatures are deterministic, so reused data
// would reproduce a signature that may already be revoked.
export async function signKycClaim({ ethers, claimSigner, identityAddress }) {
  const data = ethers.hexlify(ethers.randomBytes(32));
  const digest = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["address", "uint256", "bytes"],
      [identityAddress, KYC_TOPIC, data],
    ),
  );
  const signature = await claimSigner.signMessage(ethers.getBytes(digest));
  return { data, signature };
}

export async function approveInvestor({
  ethers,
  idFactory,
  claimIssuer,
  identityRegistry,
  owner,
  agent,
  claimSigner,
  investor,
  country = DEFAULT_COUNTRY,
}) {
  const identity = await createIdentity({ ethers, idFactory, owner, wallet: investor.address });
  const identityAddress = await identity.getAddress();
  const { data, signature } = await signKycClaim({ ethers, claimSigner, identityAddress });
  await send(
    identity
      .connect(investor)
      .addClaim(KYC_TOPIC, ECDSA_SCHEME, await claimIssuer.getAddress(), signature, data, ""),
  );
  if (!(await identityRegistry.contains(investor.address))) {
    await send(
      identityRegistry.connect(agent).registerIdentity(investor.address, identityAddress, country),
    );
  }
  return { identity, signature };
}

export async function revokeClaim({
  claimIssuer,
  identityRegistry,
  owner,
  agent,
  wallet,
  signature,
}) {
  if (!(await claimIssuer.isClaimRevoked(signature))) {
    await send(claimIssuer.connect(owner).revokeClaimBySignature(signature));
  }
  if (await identityRegistry.contains(wallet)) {
    await send(identityRegistry.connect(agent).deleteIdentity(wallet));
  }
}
