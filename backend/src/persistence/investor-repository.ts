import type { DatabaseSync } from "node:sqlite";

export interface Investor {
  wallet: string;
  identity: string;
  country: number;
  createdAt: string;
}

export interface KycClaim {
  signature: string;
  wallet: string;
  data: string;
  issuedAt: string;
}

export class InvestorRepository {
  readonly #database: DatabaseSync;

  constructor(database: DatabaseSync) {
    this.#database = database;
  }

  find(wallet: string): Investor | null {
    const row = this.#database
      .prepare(
        "SELECT wallet, identity, country, created_at AS createdAt FROM investors WHERE wallet = ?",
      )
      .get(wallet);
    return row ? ({ ...row } as unknown as Investor) : null;
  }

  insert({ wallet, identity, country }: Omit<Investor, "createdAt">): void {
    this.#database
      .prepare("INSERT INTO investors (wallet, identity, country, created_at) VALUES (?, ?, ?, ?)")
      .run(wallet, identity, country, new Date().toISOString());
  }

  activeClaim(wallet: string): KycClaim | null {
    const row = this.#database
      .prepare(
        `SELECT signature, wallet, data, issued_at AS issuedAt FROM kyc_claims
         WHERE wallet = ? AND revoked_at IS NULL`,
      )
      .get(wallet);
    return row ? ({ ...row } as unknown as KycClaim) : null;
  }

  addClaim({ signature, wallet, data }: Omit<KycClaim, "issuedAt">): void {
    this.#database
      .prepare("INSERT INTO kyc_claims (signature, wallet, data, issued_at) VALUES (?, ?, ?, ?)")
      .run(signature, wallet, data, new Date().toISOString());
  }

  markRevoked(signature: string): void {
    this.#database
      .prepare("UPDATE kyc_claims SET revoked_at = ? WHERE signature = ? AND revoked_at IS NULL")
      .run(new Date().toISOString(), signature);
  }
}
