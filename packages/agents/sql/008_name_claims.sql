-- Free names (BMC-59, Agent context §7.16). One row per claimed <label>.buymychat.eth. owner is the wallet that holds
-- it, lowercase. A label is never issued again and a wallet gets one name, so rows stay once tx_hash is set. ip_hash
-- (sha256, never the IP itself) and created_at drive the per-IP rate limit and the daily cap, because Vercel runs many
-- instances and can't count in memory. tx_hash is the register transaction, so a retried claim gets the same answer.

CREATE TABLE IF NOT EXISTS name_claims (
  label TEXT PRIMARY KEY,
  owner TEXT NOT NULL UNIQUE,
  ip_hash TEXT NOT NULL,
  tx_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS name_claims_created_idx ON name_claims (created_at);

-- One registrar key sends every claim's transactions, so claims take turns: a claim holds this row's lease while it
-- sends, and leaves the next nonce behind, because an RPC node's pending count can lag right after a send.
CREATE TABLE IF NOT EXISTS name_registrar (
  id INT PRIMARY KEY CHECK (id = 1),
  locked_by TEXT,
  locked_until TIMESTAMPTZ NOT NULL,
  next_nonce BIGINT,
  nonce_at TIMESTAMPTZ
);
INSERT INTO name_registrar (id, locked_until) VALUES (1, 'epoch') ON CONFLICT DO NOTHING;
