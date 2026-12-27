import { network } from "hardhat";

import { deployBondSystem } from "./lib/bond.js";
import { assertWritable, deploymentPath, writeDeployment } from "./lib/deployments.js";

const connection = await network.create();
try {
  const { ethers, networkName } = connection;
  if (networkName === "default") {
    throw new Error("Pass --network: the default network is lost when the script exits");
  }
  const file = deploymentPath(networkName);
  assertWritable(file, Number((await ethers.provider.getNetwork()).chainId));

  const { deployment } = await deployBondSystem(connection);
  await writeDeployment(file, deployment);

  for (const [name, address] of Object.entries(deployment.contracts)) {
    console.log(`${name}: ${address}`);
  }
  console.log(`Written to ${file}`);
} finally {
  await connection.close();
}
