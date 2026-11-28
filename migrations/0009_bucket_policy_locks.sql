CREATE TABLE bucket_policy_locks (
  account_id TEXT NOT NULL,
  jurisdiction TEXT NOT NULL,
  bucket TEXT NOT NULL,
  policy TEXT NOT NULL,
  owner TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (account_id, jurisdiction, bucket, policy)
);
