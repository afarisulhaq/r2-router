CREATE TRIGGER IF NOT EXISTS prevent_alias_for_bucket_with_quota
BEFORE INSERT ON connections
WHEN EXISTS (
  SELECT 1
  FROM connections c
  WHERE lower(c.account_id) = lower(NEW.account_id)
    AND c.jurisdiction = NEW.jurisdiction
    AND c.bucket = NEW.bucket
    AND (
      c.quota_bytes > 0 OR c.quota_objects > 0 OR c.quota_daily_writes > 0
      OR NEW.quota_bytes > 0 OR NEW.quota_objects > 0 OR NEW.quota_daily_writes > 0
    )
)
BEGIN
  SELECT RAISE(ABORT, 'R2_QUOTA_ALIAS');
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS prevent_quota_alias_on_connection_update
BEFORE UPDATE OF account_id, jurisdiction, bucket, quota_bytes, quota_objects, quota_daily_writes
ON connections
WHEN EXISTS (
  SELECT 1
  FROM connections c
  WHERE c.id <> NEW.id
    AND lower(c.account_id) = lower(NEW.account_id)
    AND c.jurisdiction = NEW.jurisdiction
    AND c.bucket = NEW.bucket
    AND (
      c.quota_bytes > 0 OR c.quota_objects > 0 OR c.quota_daily_writes > 0
      OR NEW.quota_bytes > 0 OR NEW.quota_objects > 0 OR NEW.quota_daily_writes > 0
    )
)
BEGIN
  SELECT RAISE(ABORT, 'R2_QUOTA_ALIAS');
END;
