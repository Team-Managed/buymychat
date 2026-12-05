-- The broker's books (BMC-15, Agent context 7.7): one row per earn, spend and off-chain cost, in HBAR. BMC-20 writes
-- the same entries to an HCS topic. tx_id is the Hedera transaction; an off-chain cost has none.

CREATE TABLE IF NOT EXISTS broker_ledger (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  amount NUMERIC(20, 8) NOT NULL,
  token TEXT NOT NULL,
  counterparty TEXT NOT NULL,
  tx_id TEXT NOT NULL,
  listing TEXT NOT NULL,
  note TEXT NOT NULL,
  ts TIMESTAMPTZ NOT NULL
);
