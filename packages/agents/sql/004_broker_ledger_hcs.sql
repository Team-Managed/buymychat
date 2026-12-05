-- Each broker_ledger row is also submitted to the HCS ledger topic (BMC-20). hcs_seq is its sequence number on the
-- topic, NULL until submitted. hcs_claimed_at marks a submit in progress, so two calls never send the same entry.

ALTER TABLE broker_ledger ADD COLUMN IF NOT EXISTS hcs_seq BIGINT;
ALTER TABLE broker_ledger ADD COLUMN IF NOT EXISTS hcs_claimed_at TIMESTAMPTZ;
