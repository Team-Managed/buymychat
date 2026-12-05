-- One row per settled sale (BMC-61, Agent context 7.4): an index of payments that are already public on Hedera, so
-- pages and CLIs don't scan the mirror node. Only sell() in @buymychat/agents/paid writes it, after settlement.
-- amount is the tinybars actually settled, pay_to the listing's ENS payout account, and tx_id the Hedera transaction.
-- 004 is BMC-20's broker_ledger change (PR #19).

CREATE TABLE IF NOT EXISTS sales (
  id BIGSERIAL PRIMARY KEY,
  listing TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('ask','pack','dataset','broker')),
  amount BIGINT NOT NULL,
  asset TEXT NOT NULL,
  payer_account TEXT,
  pay_to TEXT NOT NULL,
  tx_id TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sales_listing_idx ON sales (listing);
CREATE INDEX IF NOT EXISTS sales_payer_idx ON sales (payer_account);
