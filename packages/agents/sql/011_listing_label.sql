-- BMC-79: a listing's label is its id (Agent context §9). listings, nodes, edges and provenance get label in place of
-- feature_id.
-- Runs once, in one transaction, before or after 006b. It stays compatible with the code deployed before it, which
-- still writes feature_id: a trigger copies whichever of feature_id and label a writer filled into the other, until
-- 011b drops feature_id after the new code is live.

ALTER TABLE listings ADD COLUMN label TEXT;
ALTER TABLE nodes ADD COLUMN label TEXT;
ALTER TABLE edges ADD COLUMN label TEXT;
ALTER TABLE provenance ADD COLUMN label TEXT;
UPDATE listings SET label = feature_id;
UPDATE nodes SET label = feature_id;
UPDATE edges SET label = feature_id;
UPDATE provenance SET label = feature_id;

-- BEFORE triggers run before the NOT NULL constraint, so a new writer may leave feature_id out.
CREATE FUNCTION bmc79_label() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.label := COALESCE(NEW.label, NEW.feature_id); NEW.feature_id := NEW.label; RETURN NEW; END $$;
CREATE TRIGGER bmc79_label BEFORE INSERT OR UPDATE ON listings FOR EACH ROW EXECUTE FUNCTION bmc79_label();
CREATE TRIGGER bmc79_label BEFORE INSERT OR UPDATE ON nodes FOR EACH ROW EXECUTE FUNCTION bmc79_label();
CREATE TRIGGER bmc79_label BEFORE INSERT OR UPDATE ON edges FOR EACH ROW EXECUTE FUNCTION bmc79_label();
CREATE TRIGGER bmc79_label BEFORE INSERT OR UPDATE ON provenance FOR EACH ROW EXECUTE FUNCTION bmc79_label();
