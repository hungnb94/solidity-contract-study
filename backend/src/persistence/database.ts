import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS = new URL("./migrations/", import.meta.url);

export interface DeploymentIdentity {
  chainId: number;
  token: string;
  startBlockHash: string;
}

export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const database = new DatabaseSync(path);
  try {
    database.exec("PRAGMA foreign_keys = ON");
    migrate(database);
  } catch (error) {
    database.close();
    throw error;
  }
  return database;
}

export function inTransaction<T>(database: DatabaseSync, work: () => T): T {
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export function bindDeployment(database: DatabaseSync, deployment: DeploymentIdentity): void {
  const { chainId, token, startBlockHash } = deployment;
  const stored = database
    .prepare("SELECT chain_id, token, start_block_hash FROM deployment WHERE id = 1")
    .get();
  if (!stored) {
    database
      .prepare("INSERT INTO deployment (id, chain_id, token, start_block_hash) VALUES (1, ?, ?, ?)")
      .run(chainId, token, startBlockHash);
    return;
  }
  if (
    stored.chain_id !== chainId ||
    stored.token !== token ||
    stored.start_block_hash !== startBlockHash
  ) {
    throw new Error("The database belongs to another deployment: use a different DATABASE_PATH");
  }
}

function migrate(database: DatabaseSync): void {
  const applied = Number(database.prepare("PRAGMA user_version").get()?.user_version);
  for (const file of readdirSync(MIGRATIONS).sort()) {
    const version = Number.parseInt(file, 10);
    if (version <= applied) continue;
    inTransaction(database, () => {
      database.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
      database.exec(`PRAGMA user_version = ${version}`);
    });
  }
}
