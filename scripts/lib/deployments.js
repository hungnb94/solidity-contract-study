import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

export const LOCAL_CHAIN_ID = 31337;

export function deploymentPath(network, directory = "deployments") {
  return join(directory, `${network}.json`);
}

export async function readDeployment(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

export function assertWritable(file, chainId) {
  if (chainId !== LOCAL_CHAIN_ID && existsSync(file)) {
    throw new Error(`Refusing to overwrite ${file}: it records a deployment on chain ${chainId}`);
  }
}

export async function writeDeployment(
  file,
  deployment,
  { overwrite = deployment.chainId === LOCAL_CHAIN_ID } = {},
) {
  if (!overwrite) assertWritable(file, deployment.chainId);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(deployment, null, 2)}\n`);
}
