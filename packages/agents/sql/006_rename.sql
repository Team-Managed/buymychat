-- BMC-49: the agreed names (Agent context §9). features becomes listings, transcripts becomes chats, owner becomes
-- seller (devices.owner and model_usage stay), session_hash becomes chat_hash, node type session becomes chat, sale
-- kind dataset becomes chats. Fork leftovers go: node type pack and edge DERIVED_FROM.
-- Runs once, in one transaction. It stays compatible with the code deployed before it: the old names live on as a
-- view and synced columns until 006b drops them, after the new code is live.

ALTER TABLE features RENAME TO listings;
ALTER TABLE listings RENAME COLUMN owner TO seller;
ALTER TABLE listings RENAME CONSTRAINT features_pkey TO listings_pkey;
ALTER INDEX features_project_idx RENAME TO listings_project_idx;

ALTER TABLE nodes RENAME COLUMN owner TO seller;
ALTER TABLE edges RENAME COLUMN owner TO seller;
ALTER TABLE provenance RENAME COLUMN owner TO seller;
ALTER TABLE provenance RENAME COLUMN session_hash TO chat_hash;

ALTER TABLE nodes DROP CONSTRAINT nodes_type_check;
UPDATE nodes SET type = 'chat' WHERE type = 'session';
ALTER TABLE nodes ADD CONSTRAINT nodes_type_check CHECK (type IN ('feature','chat','decision','dead_end','fix','problem','file','library','commit'));
ALTER TABLE edges DROP CONSTRAINT edges_type_check;
ALTER TABLE edges ADD CONSTRAINT edges_type_check CHECK (type IN ('BUILT_IN','CONTINUES','DECIDED_FOR','FAILED_IN','SOLVES','TOUCHES','DEPENDS_ON','SHIPPED_AS'));

-- Each chat is stored once per seller and linked to every listing that uses it (Kunal, Dec 6).
-- transcripts was never written (its upload is BMC-49's PR 2), so its listing columns move to listing_chats.
ALTER TABLE transcripts RENAME TO chats;
ALTER TABLE chats RENAME COLUMN owner TO seller;
ALTER TABLE chats RENAME COLUMN session_hash TO chat_hash;
ALTER TABLE chats RENAME CONSTRAINT transcripts_pkey TO chats_pkey;
ALTER TABLE chats DROP COLUMN project;
ALTER TABLE chats DROP COLUMN listing;

-- No foreign key to listings: a republish replaces the listing's row, and its chat links stay.
CREATE TABLE listing_chats (
  listing TEXT NOT NULL,
  seller TEXT NOT NULL,
  chat_hash TEXT NOT NULL,
  PRIMARY KEY (listing, chat_hash),
  FOREIGN KEY (seller, chat_hash) REFERENCES chats (seller, chat_hash) ON DELETE CASCADE
);

ALTER TABLE sales DROP CONSTRAINT sales_kind_check;
UPDATE sales SET kind = 'chats' WHERE kind = 'dataset';
ALTER TABLE sales ADD CONSTRAINT sales_kind_check CHECK (kind IN ('ask','pack','chats','broker'));

-- Compatibility with the code deployed before this migration, dropped by 006b. A simple single-table view, so the
-- old code's inserts and deletes through features still work.
CREATE VIEW features AS SELECT seller AS owner, feature_id, project, listing, synthetic, content_hash, published_at FROM listings;
CREATE VIEW transcripts AS SELECT seller AS owner, listing FROM listing_chats;

ALTER TABLE nodes ADD COLUMN owner TEXT;
ALTER TABLE edges ADD COLUMN owner TEXT;
ALTER TABLE provenance ADD COLUMN owner TEXT;
ALTER TABLE provenance ADD COLUMN session_hash TEXT;
UPDATE nodes SET owner = seller;
UPDATE edges SET owner = seller;
UPDATE provenance SET owner = seller, session_hash = chat_hash;

-- The old getNodes groups by (owner, feature_id, id), which only works while that's the primary key. Edges and
-- quotes point at nodes through a unique index on the new names instead, which 006b makes the primary key.
CREATE UNIQUE INDEX nodes_seller_idx ON nodes (seller, feature_id, id);
ALTER TABLE nodes DROP CONSTRAINT nodes_pkey CASCADE;
ALTER TABLE edges ADD CONSTRAINT edges_src_fkey FOREIGN KEY (seller, feature_id, src) REFERENCES nodes (seller, feature_id, id) ON DELETE CASCADE;
ALTER TABLE edges ADD CONSTRAINT edges_dst_fkey FOREIGN KEY (seller, feature_id, dst) REFERENCES nodes (seller, feature_id, id) ON DELETE CASCADE;
ALTER TABLE provenance ADD CONSTRAINT provenance_node_fkey FOREIGN KEY (seller, feature_id, node_id) REFERENCES nodes (seller, feature_id, id) ON DELETE CASCADE;
ALTER TABLE nodes ALTER COLUMN owner SET NOT NULL;
ALTER TABLE nodes ADD CONSTRAINT nodes_pkey PRIMARY KEY (owner, feature_id, id);

-- Whichever name a writer used, both columns end up equal, and an old writer's node type session becomes chat.
CREATE FUNCTION bmc49_old_owner() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.seller := COALESCE(NEW.seller, NEW.owner); NEW.owner := NEW.seller; IF NEW.type = 'session' THEN NEW.type := 'chat'; END IF; RETURN NEW; END $$;
CREATE FUNCTION bmc49_old_provenance() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.seller := COALESCE(NEW.seller, NEW.owner); NEW.owner := NEW.seller; NEW.chat_hash := COALESCE(NEW.chat_hash, NEW.session_hash); NEW.session_hash := NEW.chat_hash; RETURN NEW; END $$;
CREATE TRIGGER bmc49_old_names BEFORE INSERT OR UPDATE ON nodes FOR EACH ROW EXECUTE FUNCTION bmc49_old_owner();
CREATE TRIGGER bmc49_old_names BEFORE INSERT OR UPDATE ON edges FOR EACH ROW EXECUTE FUNCTION bmc49_old_owner();
CREATE TRIGGER bmc49_old_names BEFORE INSERT OR UPDATE ON provenance FOR EACH ROW EXECUTE FUNCTION bmc49_old_provenance();
