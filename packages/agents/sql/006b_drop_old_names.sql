-- BMC-49: drops 006's compatibility with the code deployed before it. Run it only once the new code is live and no
-- open branch reads the old names: `pnpm --filter @buymychat/agents db:migrate 006b_drop_old_names.sql`.

DROP VIEW features;
DROP VIEW transcripts;
DROP TRIGGER bmc49_old_names ON nodes;
DROP TRIGGER bmc49_old_names ON edges;
DROP TRIGGER bmc49_old_names ON provenance;
DROP FUNCTION bmc49_old_owner();
DROP FUNCTION bmc49_old_provenance();
ALTER TABLE nodes DROP CONSTRAINT nodes_pkey;
ALTER TABLE nodes DROP COLUMN owner;
ALTER TABLE nodes ADD CONSTRAINT nodes_pkey PRIMARY KEY USING INDEX nodes_seller_idx;
ALTER TABLE edges DROP COLUMN owner;
ALTER TABLE provenance DROP COLUMN owner;
ALTER TABLE provenance DROP COLUMN session_hash;
ALTER TABLE listings RENAME CONSTRAINT features_listing_key TO listings_listing_key;
