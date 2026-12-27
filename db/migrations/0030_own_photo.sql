-- The photo is of a person, not of a company: it is small and stays with their data. The column was never used.
ALTER TABLE user_settings DROP COLUMN photo_url;
--> statement-breakpoint
ALTER TABLE user_settings ADD COLUMN photo_jpeg bytea CHECK (octet_length(photo_jpeg) <= 100000);
