-- BMC-79: a listing's label is its id (Agent context §9). listings, nodes, edges and provenance get label in place of
-- feature_id, and the top node's type feature becomes listing.
-- Runs once, in one transaction, before or after 006b. It stays compatible with the code deployed before it, which
-- still writes feature_id and type feature: a trigger copies whichever of feature_id and label a writer filled into
-- the other, and turns type feature into listing, until 011b drops feature_id after the new code is live.

ALTER TABLE listings ADD COLUMN label TEXT;
ALTER TABLE nodes ADD COLUMN label TEXT;
ALTER TABLE edges ADD COLUMN label TEXT;
ALTER TABLE provenance ADD COLUMN label TEXT;
UPDATE listings SET label = feature_id;
UPDATE nodes SET label = feature_id;
UPDATE edges SET label = feature_id;
UPDATE provenance SET label = feature_id;

ALTER TABLE nodes DROP CONSTRAINT nodes_type_check;
UPDATE nodes SET type = 'listing' WHERE type = 'feature';
ALTER TABLE nodes ADD CONSTRAINT nodes_type_check CHECK (type IN ('listing','chat','decision','dead_end','fix','problem','file','library','commit'));

-- BEFORE triggers run before the NOT NULL and CHECK constraints, so a new writer may leave feature_id out and an old
-- writer may still send type feature.
CREATE FUNCTION bmc79_label() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.label := COALESCE(NEW.label, NEW.feature_id); NEW.feature_id := NEW.label; RETURN NEW; END $$;
CREATE FUNCTION bmc79_node() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.label := COALESCE(NEW.label, NEW.feature_id); NEW.feature_id := NEW.label; IF NEW.type = 'feature' THEN NEW.type := 'listing'; END IF; RETURN NEW; END $$;
CREATE TRIGGER bmc79_label BEFORE INSERT OR UPDATE ON listings FOR EACH ROW EXECUTE FUNCTION bmc79_label();
CREATE TRIGGER bmc79_label BEFORE INSERT OR UPDATE ON nodes FOR EACH ROW EXECUTE FUNCTION bmc79_node();
CREATE TRIGGER bmc79_label BEFORE INSERT OR UPDATE ON edges FOR EACH ROW EXECUTE FUNCTION bmc79_label();
CREATE TRIGGER bmc79_label BEFORE INSERT OR UPDATE ON provenance FOR EACH ROW EXECUTE FUNCTION bmc79_label();
