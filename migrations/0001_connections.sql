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
