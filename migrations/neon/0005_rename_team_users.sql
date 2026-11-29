-- Ganti nama team_users menjadi users beserta indeks dan constraint-nya.
-- Data tetap; foreign key bucket_access.user_id mengikuti nama baru otomatis.
ALTER TABLE team_users RENAME TO users;
ALTER INDEX IF EXISTS team_users_pkey RENAME TO users_pkey;
ALTER INDEX IF EXISTS team_users_email_key RENAME TO users_email_key;
ALTER INDEX IF EXISTS team_users_email_casefold RENAME TO users_email_casefold;
