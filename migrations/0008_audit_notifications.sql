CREATE TABLE administrative_audit (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  subject TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX administrative_audit_time ON administrative_audit(created_at DESC, id DESC);

CREATE TABLE notification_recipients (
  user_id TEXT PRIMARY KEY,
  capacity INTEGER NOT NULL CHECK (capacity IN (0, 1)),
  failure INTEGER NOT NULL CHECK (failure IN (0, 1))
);
INSERT INTO notification_recipients VALUES ('admin', 1, 1);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('capacity', 'failure')),
  event_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT,
  UNIQUE (user_id, connection_id, kind, event_key)
);
CREATE INDEX notifications_user_time ON notifications(user_id, created_at DESC);
