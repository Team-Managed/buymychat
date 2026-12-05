-- Device login (BMC-54, Agent context §7.15). Each CLI or MCP install is a device with its own key. The owner
-- approves it once from MetaMask (EIP-712 AuthorizeDevice), the device registers that approval here, and then it
-- signs every request itself. Addresses are stored lowercase. A revoked device stays revoked: its key is never
-- accepted again, and the owner approves a new key instead.

CREATE TABLE IF NOT EXISTS devices (
  device TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  signature TEXT NOT NULL,
  registered_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS devices_owner_idx ON devices (owner);
