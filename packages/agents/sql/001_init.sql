-- The published copy of each listing (BMC-47, Agent context 7.3). Only POST /api/publish writes it.
-- Rows are approved, redacted content only, so there is no status column.
-- A project is one repo, named by an ENS name so it is unique across the market (default <package>.<owner>).
-- It groups every session and feature built for it, across creators: each creator publishes their own
-- under their own ENS name, and the API checks the project's ENS members record before accepting it.
-- Every table is keyed by the creator (owner, their ENS name) and the feature, so one creator's
-- publish can never touch another's rows, and a node shared by two features is stored once per feature.

CREATE TABLE IF NOT EXISTS features (
  owner TEXT NOT NULL,
  feature_id TEXT NOT NULL,
  project TEXT NOT NULL,
  listing TEXT NOT NULL UNIQUE,
  synthetic BOOLEAN NOT NULL,
  content_hash TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (owner, feature_id)
);
CREATE INDEX IF NOT EXISTS features_project_idx ON features (project);

CREATE TABLE IF NOT EXISTS nodes (
  owner TEXT NOT NULL,
  feature_id TEXT NOT NULL,
  id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('feature','session','decision','dead_end','fix','problem','file','library','commit','pack')),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  synthetic BOOLEAN NOT NULL,
  data JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL,
  search TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', title || ' ' || body)) STORED,
  PRIMARY KEY (owner, feature_id, id),
  FOREIGN KEY (owner, feature_id) REFERENCES features (owner, feature_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS nodes_search_idx ON nodes USING GIN (search);

CREATE TABLE IF NOT EXISTS edges (
  owner TEXT NOT NULL,
  feature_id TEXT NOT NULL,
  src TEXT NOT NULL,
  dst TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('BUILT_IN','CONTINUES','DECIDED_FOR','FAILED_IN','SOLVES','TOUCHES','DEPENDS_ON','SHIPPED_AS','DERIVED_FROM')),
  PRIMARY KEY (owner, feature_id, src, dst, type),
  FOREIGN KEY (owner, feature_id, src) REFERENCES nodes (owner, feature_id, id) ON DELETE CASCADE,
  FOREIGN KEY (owner, feature_id, dst) REFERENCES nodes (owner, feature_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS provenance (
  owner TEXT NOT NULL,
  feature_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  session_hash TEXT NOT NULL,
  message_id TEXT NOT NULL,
  quote TEXT CHECK (char_length(quote) <= 240),
  PRIMARY KEY (owner, feature_id, node_id, message_id),
  FOREIGN KEY (owner, feature_id, node_id) REFERENCES nodes (owner, feature_id, id) ON DELETE CASCADE
);

-- Training data (BMC-49, rules in 7.14): one approved trajectory per row. Each creator has one dataset
-- listing per project, <project label>-data.<owner>, and its full set is that project's sessions.
CREATE TABLE IF NOT EXISTS transcripts (
  owner TEXT NOT NULL,
  session_hash TEXT NOT NULL,
  project TEXT NOT NULL,
  listing TEXT NOT NULL,
  synthetic BOOLEAN NOT NULL,
  record JSONB NOT NULL,
  sha256 TEXT NOT NULL,
  stats JSONB NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (owner, session_hash)
);
CREATE INDEX IF NOT EXISTS transcripts_project_idx ON transcripts (project);

-- Hosted model calls: tokens used per creator per UTC day, for the daily cap. Never the text.
CREATE TABLE IF NOT EXISTS model_usage (
  owner TEXT NOT NULL,
  day DATE NOT NULL,
  input_tokens BIGINT NOT NULL DEFAULT 0,
  output_tokens BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (owner, day)
);
