-- Choosing a company needs the ones of a person before any company is chosen. Only their own rows, and only to read.
CREATE POLICY own_membership ON team_members FOR SELECT USING (user_id = nullif(current_setting('app.user_id', true), ''));
CREATE INDEX team_members_user_idx ON team_members (user_id);
