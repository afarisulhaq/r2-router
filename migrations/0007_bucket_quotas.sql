ALTER TABLE connections ADD COLUMN quota_bytes INTEGER NOT NULL DEFAULT 0 CHECK (quota_bytes >= 0);
ALTER TABLE connections ADD COLUMN quota_objects INTEGER NOT NULL DEFAULT 0 CHECK (quota_objects >= 0);
ALTER TABLE connections ADD COLUMN quota_daily_writes INTEGER NOT NULL DEFAULT 0 CHECK (quota_daily_writes >= 0);

CREATE TABLE quota_state (
  connection_id TEXT PRIMARY KEY REFERENCES connections(id) ON DELETE CASCADE,
  generation TEXT,
  scan_id TEXT,
  cursor TEXT,
  dirty INTEGER NOT NULL DEFAULT 0 CHECK (dirty IN (0, 1)),
  bytes INTEGER NOT NULL DEFAULT 0,
  objects INTEGER NOT NULL DEFAULT 0,
  reconciled_at TEXT
);

CREATE TABLE quota_inventory (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  generation TEXT NOT NULL,
  object_key TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes >= 0),
  PRIMARY KEY (connection_id, generation, object_key)
);

CREATE TABLE quota_reservations (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes >= 0),
  objects INTEGER NOT NULL CHECK (objects IN (0, 1)),
  created_at TEXT NOT NULL,
  UNIQUE (connection_id, object_key)
);
CREATE INDEX quota_reservations_bucket ON quota_reservations(connection_id, created_at);

CREATE TABLE quota_daily (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  writes INTEGER NOT NULL CHECK (writes >= 0),
  PRIMARY KEY (connection_id, day)
);
