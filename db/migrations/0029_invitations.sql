-- A person joins with the link of their email. Only the hash is saved, and sending it again changes it.
ALTER TABLE team_members ADD COLUMN invitation_hash text UNIQUE, ADD COLUMN invitation_expires_at timestamptz;
--> statement-breakpoint
-- Noting when somebody was here is not a change of the member: it must not make the edition of an Admin fail.
DROP TRIGGER touch ON team_members;
--> statement-breakpoint
CREATE TRIGGER touch BEFORE UPDATE ON team_members FOR EACH ROW WHEN (OLD.last_access_at IS NOT DISTINCT FROM NEW.last_access_at) EXECUTE FUNCTION touch_row();
