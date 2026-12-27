CREATE TABLE deployment (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  chain_id INTEGER NOT NULL,
  token TEXT NOT NULL,
  start_block_hash TEXT NOT NULL
);

CREATE TABLE investors (
  wallet TEXT PRIMARY KEY,
  identity TEXT NOT NULL,
  country INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE kyc_claims (
  signature TEXT PRIMARY KEY,
  wallet TEXT NOT NULL REFERENCES investors(wallet),
  data TEXT NOT NULL,
  issued_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE UNIQUE INDEX one_active_claim ON kyc_claims(wallet) WHERE revoked_at IS NULL;

CREATE TABLE transactions (
  hash TEXT PRIMARY KEY,
  signer TEXT NOT NULL,
  purpose TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'MINED', 'FAILED')),
  block_number INTEGER,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
