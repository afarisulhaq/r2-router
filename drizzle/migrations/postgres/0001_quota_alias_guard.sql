CREATE OR REPLACE FUNCTION check_quota_alias() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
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
  ) THEN
    RAISE EXCEPTION 'R2_QUOTA_ALIAS';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS prevent_quota_alias ON connections;
--> statement-breakpoint
CREATE TRIGGER prevent_quota_alias
BEFORE INSERT OR UPDATE OF account_id, jurisdiction, bucket, quota_bytes, quota_objects, quota_daily_writes
ON connections FOR EACH ROW EXECUTE FUNCTION check_quota_alias();
