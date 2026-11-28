CREATE TABLE webhook_outbox (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('capacity', 'failure')),
  event_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  lease TEXT,
  lease_until TEXT,
  sent_at TEXT,
  UNIQUE (connection_id, kind, event_key)
);
CREATE INDEX webhook_outbox_pending ON webhook_outbox(sent_at, next_attempt_at, lease_until);
