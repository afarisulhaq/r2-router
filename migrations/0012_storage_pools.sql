CREATE TABLE storage_pools (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  method TEXT NOT NULL CHECK (method IN ('priority', 'round-robin', 'free-space'))
);

CREATE TABLE storage_pool_members (
  pool_id TEXT NOT NULL REFERENCES storage_pools(id) ON DELETE CASCADE,
  connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE RESTRICT,
  position INTEGER NOT NULL,
  PRIMARY KEY (pool_id, connection_id),
  UNIQUE (pool_id, position)
);
