-- The access lives in this app: the session keeps our own company id.
ALTER TABLE organizations DROP COLUMN clerk_org_id;
DELETE FROM webhook_events WHERE provider = 'clerk';
ALTER TABLE webhook_events DROP CONSTRAINT webhook_events_provider_check, ADD CONSTRAINT webhook_events_provider_check CHECK (provider IN ('billing'));
