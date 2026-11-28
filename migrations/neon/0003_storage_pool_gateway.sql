ALTER TABLE storage_pools ADD COLUMN placement_cursor INTEGER NOT NULL DEFAULT 0;

CREATE TABLE storage_pool_keys (
  access_key_id TEXT PRIMARY KEY,
  pool_id TEXT NOT NULL REFERENCES storage_pools(id) ON DELETE CASCADE,
  permission TEXT NOT NULL CHECK (permission IN ('read', 'write')),
  secret_cipher TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE storage_pool_objects (
  pool_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
  etag TEXT NOT NULL DEFAULT '',
  modified_at TEXT NOT NULL,
  upload_id TEXT,
  state TEXT NOT NULL CHECK (state IN ('pending', 'ready', 'deleting', 'finalizing', 'deleted')),
  PRIMARY KEY (pool_id, object_key),
  FOREIGN KEY (pool_id, connection_id) REFERENCES storage_pool_members(pool_id, connection_id)
);
