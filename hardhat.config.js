import { configVariable, defineConfig } from "hardhat/config";
import toolbox from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import upgrades from "@openzeppelin/hardhat-upgrades";

const settings = { optimizer: { enabled: true, runs: 200 } };
const TREX = "@tokenysolutions/t-rex/contracts/";
const OID = "@onchain-id/solidity/contracts/";

export default defineConfig({
  plugins: [toolbox, upgrades],
  solidity: {
    compilers: [
      { version: "0.8.17", settings },
      { version: "0.8.28", settings },
    ],
    npmFilesToBuild: [
      TREX + "factory/TREXFactory.sol",
      TREX + "token/Token.sol",
      TREX + "registry/implementation/IdentityRegistry.sol",
      TREX + "registry/implementation/IdentityRegistryStorage.sol",
      TREX + "registry/implementation/ClaimTopicsRegistry.sol",
      TREX + "registry/implementation/TrustedIssuersRegistry.sol",
      TREX + "compliance/modular/ModularCompliance.sol",
      TREX + "proxy/authority/TREXImplementationAuthority.sol",
      OID + "Identity.sol",
      OID + "ClaimIssuer.sol",
      OID + "factory/IdFactory.sol",
      OID + "proxy/ImplementationAuthority.sol",
    ],
  },
  test: { mocha: { parallel: true, timeout: 120_000 } },
  networks: {
    // Failed transactions must still return a hash over RPC so they can be traced.
    node: { type: "edr-simulated", throwOnTransactionFailures: false },
    sepolia: {
      type: "http",
      chainId: 11155111,
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },
  },
  verify: { etherscan: { apiKey: configVariable("ETHERSCAN_API_KEY") } },
});
