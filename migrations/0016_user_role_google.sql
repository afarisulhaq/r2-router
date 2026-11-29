-- Role pengguna (admin/member) dan identitas Google untuk login OAuth.
-- Pengguna yang sudah ada menjadi member; admin bawaan tetap lewat APP_PASSWORD.
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'member';
ALTER TABLE users ADD COLUMN google_sub TEXT;
CREATE UNIQUE INDEX users_google_sub ON users(google_sub);
