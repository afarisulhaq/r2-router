-- Ganti nama team_users menjadi users. Data tetap; SQLite memperbarui
-- referensi foreign key (bucket_access.user_id) ke nama baru secara otomatis.
ALTER TABLE team_users RENAME TO users;
