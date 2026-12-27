import { network } from "hardhat";

import { deployBondSystem } from "./bond.js";
import { deploymentPath, writeDeployment } from "./deployments.js";

export async function startLocalChain({ directory }) {
  const server = await network.createServer("node", "127.0.0.1", 0);
  const { port } = await server.listen();
  const url = `http://127.0.0.1:${port}`;
  let connection;

  const close = async () => {
    try {
      await connection?.close();
    } finally {
      await server.close();
    }
  };

  try {
    connection = await network.create({ network: "localhost", override: { url } });
    const { deployment } = await deployBondSystem(connection);
    const deploymentFile = deploymentPath("localhost", directory);
    await writeDeployment(deploymentFile, deployment);
    return { url, connection, deploymentFile, close };
  } catch (error) {
    await close();
    throw error;
  }
}
