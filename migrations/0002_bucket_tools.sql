ALTER TABLE connections ADD COLUMN max_file_bytes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE connections ADD COLUMN capacity_warning_bytes INTEGER NOT NULL DEFAULT 0;

CREATE TABLE bucket_metrics (
  connection_id TEXT PRIMARY KEY REFERENCES connections(id) ON DELETE CASCADE,
  object_count INTEGER NOT NULL DEFAULT 0,
  storage_bytes INTEGER NOT NULL DEFAULT 0,
  cursor TEXT,
  scanning INTEGER NOT NULL DEFAULT 0,
  scan_count INTEGER NOT NULL DEFAULT 0,
  scan_bytes INTEGER NOT NULL DEFAULT 0,
  scan_started_at TEXT,
  updated_at TEXT
);

CREATE TABLE upload_sessions (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  part_size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'uploading'
);

CREATE INDEX upload_sessions_connection ON upload_sessions(connection_id, status);
CREATE TABLE upload_parts (
  upload_id TEXT NOT NULL REFERENCES upload_sessions(id) ON DELETE CASCADE,
  part_number INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  etag TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  PRIMARY KEY (upload_id, part_number)
);

CREATE TABLE activity (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  object_key TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX activity_connection ON activity(connection_id, created_at DESC);
