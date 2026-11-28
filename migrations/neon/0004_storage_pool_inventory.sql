CREATE TABLE storage_pool_scans (
  pool_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  scan_id TEXT NOT NULL,
  cursor TEXT NOT NULL DEFAULT '',
  done INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (pool_id, connection_id),
  FOREIGN KEY (pool_id, connection_id) REFERENCES storage_pool_members(pool_id, connection_id)
);

CREATE TABLE storage_pool_candidates (
  pool_id TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  etag TEXT NOT NULL,
  modified_at TEXT NOT NULL,
  PRIMARY KEY (pool_id, object_key, connection_id),
  FOREIGN KEY (pool_id, connection_id) REFERENCES storage_pool_members(pool_id, connection_id)
);
