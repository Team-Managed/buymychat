-- Withdraw (BMC-80, Agent context 7.4): a seller takes a published listing off sale. Its rows are deleted like a
-- republish replaces them, and its sales stay. This table remembers the name, so the routes answer 404 "withdrawn"
-- instead of "not published". Publishing the same name again deletes its row. A new table, so the code deployed
-- before it keeps working.

CREATE TABLE IF NOT EXISTS withdrawn_listings (
  listing TEXT PRIMARY KEY,
  seller TEXT NOT NULL,
  withdrawn_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
