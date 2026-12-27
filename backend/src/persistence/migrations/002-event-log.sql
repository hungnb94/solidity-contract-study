CREATE TABLE indexed_blocks (
  number INTEGER PRIMARY KEY,
  hash TEXT NOT NULL
);

CREATE TABLE chain_events (
  tx_hash TEXT NOT NULL,
  log_index INTEGER NOT NULL,
  block_number INTEGER NOT NULL REFERENCES indexed_blocks(number),
  contract TEXT NOT NULL,
  name TEXT NOT NULL,
  args TEXT NOT NULL,
  PRIMARY KEY (tx_hash, log_index)
);

CREATE INDEX events_by_name ON chain_events(name, block_number);

CREATE VIEW balance_changes AS
  SELECT block_number, json_extract(args, '$.to') AS wallet,
         CAST(json_extract(args, '$.value') AS INTEGER) AS delta
  FROM chain_events WHERE name = 'Transfer'
  UNION ALL
  SELECT block_number, json_extract(args, '$.from'),
         -CAST(json_extract(args, '$.value') AS INTEGER)
  FROM chain_events WHERE name = 'Transfer';

CREATE VIEW holder_balances AS
  SELECT wallet, CAST(SUM(delta) AS TEXT) AS balance FROM balance_changes
  WHERE wallet <> '0x0000000000000000000000000000000000000000'
  GROUP BY wallet HAVING SUM(delta) <> 0;

CREATE VIEW coupons AS
  SELECT CAST(json_extract(args, '$.couponId') AS INTEGER) AS id,
         CAST(json_extract(args, '$.recordBlock') AS INTEGER) AS record_block,
         json_extract(args, '$.amountPerBond') AS amount_per_bond,
         json_extract(args, '$.totalAmount') AS total_amount
  FROM chain_events WHERE name = 'CouponDeclared';

CREATE VIEW coupon_claims AS
  SELECT CAST(json_extract(args, '$.couponId') AS INTEGER) AS coupon_id,
         json_extract(args, '$.wallet') AS wallet,
         json_extract(args, '$.amount') AS amount,
         tx_hash, block_number, log_index
  FROM chain_events WHERE name = 'CouponClaimed';

CREATE VIEW coupon_units AS
  SELECT coupon_id, wallet, CAST(SUM(units) AS TEXT) AS units FROM (
    SELECT c.id AS coupon_id, b.wallet AS wallet, b.delta AS units
      FROM coupons c JOIN balance_changes b ON b.block_number <= c.record_block
    UNION ALL
    SELECT CAST(json_extract(args, '$.couponId') AS INTEGER), json_extract(args, '$.newWallet'),
           CAST(json_extract(args, '$.units') AS INTEGER)
      FROM chain_events WHERE name = 'ClaimReassigned'
    UNION ALL
    SELECT CAST(json_extract(args, '$.couponId') AS INTEGER), json_extract(args, '$.lostWallet'),
           -CAST(json_extract(args, '$.units') AS INTEGER)
      FROM chain_events WHERE name = 'ClaimReassigned'
  )
  WHERE wallet <> '0x0000000000000000000000000000000000000000'
  GROUP BY coupon_id, wallet HAVING SUM(units) > 0;
