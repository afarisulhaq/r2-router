-- Satu tim boleh punya banyak virtual bucket: index team_id pada storage_pools tidak lagi unik.
DROP INDEX "storage_pools_team";
CREATE INDEX "storage_pools_team" ON "storage_pools" USING btree ("team_id");
