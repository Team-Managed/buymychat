-- Download again (BMC-76, Agent context 7.4): a purchase belongs to the buyer's wallet, not to the pocket that paid.
-- sell() stores the wallet that approved the paying device (devices.owner, lowercase), found through the pocket's EVM
-- alias. Null for a plain x402 buyer with no device, or when the lookup failed. Nullable and additive, so the code
-- deployed before it keeps working.

ALTER TABLE sales ADD COLUMN IF NOT EXISTS buyer_wallet TEXT;
CREATE INDEX IF NOT EXISTS sales_buyer_wallet_idx ON sales (buyer_wallet, listing, kind);
