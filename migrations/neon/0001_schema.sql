CREATE TABLE connections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  account_id TEXT NOT NULL,
  bucket TEXT NOT NULL,
  jurisdiction TEXT NOT NULL DEFAULT '',
  access_key_cipher TEXT NOT NULL,
  secret_key_cipher TEXT NOT NULL,
  created_at TEXT NOT NULL
);

ALTER TABLE connections ADD COLUMN max_file_bytes BIGINT NOT NULL DEFAULT 0;
ALTER TABLE connections ADD COLUMN capacity_warning_bytes BIGINT NOT NULL DEFAULT 0;

CREATE TABLE bucket_metrics (
  connection_id TEXT PRIMARY KEY REFERENCES connections(id) ON DELETE CASCADE,
  object_count INTEGER NOT NULL DEFAULT 0,
  storage_bytes BIGINT NOT NULL DEFAULT 0,
  cursor TEXT,
  scanning INTEGER NOT NULL DEFAULT 0,
  scan_count INTEGER NOT NULL DEFAULT 0,
  scan_bytes BIGINT NOT NULL DEFAULT 0,
  scan_started_at TEXT,
  updated_at TEXT
);

CREATE TABLE upload_sessions (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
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
  size_bytes BIGINT NOT NULL,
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

CREATE TABLE team_users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0,
  session_version INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE bucket_access (
  user_id TEXT NOT NULL REFERENCES team_users(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  permission TEXT NOT NULL CHECK(permission IN ('read', 'write')),
  PRIMARY KEY(user_id, connection_id)
);
CREATE TABLE login_attempts (
  identity TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(identity, window_start)
);

ALTER TABLE activity ADD COLUMN actor_id TEXT NOT NULL DEFAULT 'admin';

CREATE TABLE s3_keys (
  access_key_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  permission TEXT NOT NULL CHECK(permission IN ('read', 'write')),
  secret_cipher TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX s3_keys_connection ON s3_keys(connection_id, owner_id);

ALTER TABLE upload_sessions ADD COLUMN source TEXT NOT NULL DEFAULT 'app';

ALTER TABLE connections ADD COLUMN quota_bytes BIGINT NOT NULL DEFAULT 0 CHECK (quota_bytes >= 0);
ALTER TABLE connections ADD COLUMN quota_objects INTEGER NOT NULL DEFAULT 0 CHECK (quota_objects >= 0);
ALTER TABLE connections ADD COLUMN quota_daily_writes INTEGER NOT NULL DEFAULT 0 CHECK (quota_daily_writes >= 0);

CREATE TABLE quota_state (
  connection_id TEXT PRIMARY KEY REFERENCES connections(id) ON DELETE CASCADE,
  generation TEXT,
  scan_id TEXT,
  cursor TEXT,
  dirty INTEGER NOT NULL DEFAULT 0 CHECK (dirty IN (0, 1)),
  bytes BIGINT NOT NULL DEFAULT 0,
  objects INTEGER NOT NULL DEFAULT 0,
  reconciled_at TEXT
);

CREATE TABLE quota_inventory (
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  generation TEXT NOT NULL,
  object_key TEXT NOT NULL,
  bytes BIGINT NOT NULL CHECK (bytes >= 0),
  PRIMARY KEY (connection_id, generation, object_key)
);

CREATE TABLE quota_reservations (
  id TEXT PRIMARY KEY,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL,
  bytes BIGINT NOT NULL CHECK (bytes >= 0),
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

CREATE TABLE bucket_policy_locks (
  account_id TEXT NOT NULL,
  jurisdiction TEXT NOT NULL,
  bucket TEXT NOT NULL,
  policy TEXT NOT NULL,
  owner TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (account_id, jurisdiction, bucket, policy)
);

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

CREATE UNIQUE INDEX team_users_email_casefold ON team_users(lower(email));
CREATE INDEX connections_physical_bucket ON connections(lower(account_id), jurisdiction, bucket);

CREATE FUNCTION check_quota_alias() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM connections c WHERE c.id <> NEW.id
      AND lower(c.account_id) = lower(NEW.account_id)
      AND c.jurisdiction = NEW.jurisdiction AND c.bucket = NEW.bucket
      AND (c.quota_bytes > 0 OR c.quota_objects > 0 OR c.quota_daily_writes > 0
        OR NEW.quota_bytes > 0 OR NEW.quota_objects > 0 OR NEW.quota_daily_writes > 0)
  ) THEN
    RAISE EXCEPTION 'R2_QUOTA_ALIAS';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER prevent_quota_alias
BEFORE INSERT OR UPDATE OF account_id, jurisdiction, bucket, quota_bytes, quota_objects, quota_daily_writes
ON connections FOR EACH ROW EXECUTE FUNCTION check_quota_alias();
