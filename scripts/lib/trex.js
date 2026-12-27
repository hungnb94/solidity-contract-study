const SALT = "BOND1";
const CLAIM_PURPOSE = 3;
const ECDSA_KEY_TYPE = 1;

export const KYC_TOPIC = 1n;

const TREX_VERSION = { major: 4, minor: 1, patch: 6 };
const IMPLEMENTATIONS = {
  tokenImplementation: "Token",
  ctrImplementation: "ClaimTopicsRegistry",
  irImplementation: "IdentityRegistry",
  irsImplementation: "IdentityRegistryStorage",
  tirImplementation: "TrustedIssuersRegistry",
  mcImplementation: "ModularCompliance",
};

export async function deployTrexSuite({
  ethers,
  owner,
  claimSignerAddress,
  agentAddresses,
  moduleAddresses,
}) {
  const Z = ethers.ZeroAddress;
  const send = async (transaction) => (await transaction).wait();
  const deploy = async (name, args = []) => {
    const contract = await ethers.deployContract(name, args, owner);
    await contract.waitForDeployment();
    return contract;
  };

  const identityImplementation = await deploy("Identity", [owner.address, true]);
  const identityAuthority = await deploy(
    "@onchain-id/solidity/contracts/proxy/ImplementationAuthority.sol:ImplementationAuthority",
    [await identityImplementation.getAddress()],
  );
  const idFactory = await deploy("IdFactory", [await identityAuthority.getAddress()]);

  const implementations = {};
  for (const [field, name] of Object.entries(IMPLEMENTATIONS)) {
    implementations[field] = await (await deploy(name)).getAddress();
  }
  const trexAuthority = await deploy("TREXImplementationAuthority", [true, Z, Z]);
  await send(trexAuthority.addAndUseTREXVersion(TREX_VERSION, implementations));
  const factory = await deploy("TREXFactory", [
    await trexAuthority.getAddress(),
    await idFactory.getAddress(),
  ]);
  await send(idFactory.addTokenFactory(await factory.getAddress()));
  await send(trexAuthority.setTREXFactory(await factory.getAddress()));

  const claimIssuer = await deploy("ClaimIssuer", [owner.address]);
  const signerKey = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(["address"], [claimSignerAddress]),
  );
  await send(claimIssuer.addKey(signerKey, CLAIM_PURPOSE, ECDSA_KEY_TYPE));

  await send(
    factory.deployTREXSuite(
      SALT,
      {
        owner: owner.address,
        name: "Bond",
        symbol: "BND",
        decimals: 0,
        irs: Z,
        ONCHAINID: Z,
        irAgents: agentAddresses,
        tokenAgents: agentAddresses,
        complianceModules: moduleAddresses,
        complianceSettings: [],
      },
      {
        claimTopics: [KYC_TOPIC],
        issuers: [await claimIssuer.getAddress()],
        issuerClaims: [[KYC_TOPIC]],
      },
    ),
  );

  const token = await ethers.getContractAt("Token", await factory.getToken(SALT), owner);
  const identityRegistry = await ethers.getContractAt(
    "IdentityRegistry",
    await token.identityRegistry(),
    owner,
  );
  const compliance = await ethers.getContractAt(
    "ModularCompliance",
    await token.compliance(),
    owner,
  );

  return { token, identityRegistry, compliance, idFactory, claimIssuer };
}
