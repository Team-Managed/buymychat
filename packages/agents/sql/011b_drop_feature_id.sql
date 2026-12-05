-- BMC-79: drops 011's compatibility with the code deployed before it, and keys every table by label. Run it only once
-- the new code is live, after 006b: `pnpm --filter @buymychat/agents db:migrate 011b_drop_feature_id.sql`.

DROP TRIGGER bmc79_label ON listings;
DROP TRIGGER bmc79_label ON nodes;
DROP TRIGGER bmc79_label ON edges;
DROP TRIGGER bmc79_label ON provenance;
DROP FUNCTION bmc79_label();
DROP FUNCTION bmc79_node();

-- CASCADE drops the keys built on feature_id; they come back on label below.
ALTER TABLE provenance DROP COLUMN feature_id CASCADE;
ALTER TABLE edges DROP COLUMN feature_id CASCADE;
ALTER TABLE nodes DROP COLUMN feature_id CASCADE;
ALTER TABLE listings DROP COLUMN feature_id CASCADE;

ALTER TABLE listings ALTER COLUMN label SET NOT NULL, ADD CONSTRAINT listings_pkey PRIMARY KEY (seller, label);
ALTER TABLE nodes ALTER COLUMN label SET NOT NULL, ADD CONSTRAINT nodes_pkey PRIMARY KEY (seller, label, id),
  ADD CONSTRAINT nodes_listing_fkey FOREIGN KEY (seller, label) REFERENCES listings (seller, label) ON DELETE CASCADE;
ALTER TABLE edges ALTER COLUMN label SET NOT NULL, ADD CONSTRAINT edges_pkey PRIMARY KEY (seller, label, src, dst, type),
  ADD CONSTRAINT edges_src_fkey FOREIGN KEY (seller, label, src) REFERENCES nodes (seller, label, id) ON DELETE CASCADE,
  ADD CONSTRAINT edges_dst_fkey FOREIGN KEY (seller, label, dst) REFERENCES nodes (seller, label, id) ON DELETE CASCADE;
ALTER TABLE provenance ALTER COLUMN label SET NOT NULL, ADD CONSTRAINT provenance_pkey PRIMARY KEY (seller, label, node_id, message_id),
  ADD CONSTRAINT provenance_node_fkey FOREIGN KEY (seller, label, node_id) REFERENCES nodes (seller, label, id) ON DELETE CASCADE;
