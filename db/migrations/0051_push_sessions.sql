-- Cerrar una sesión calla los avisos de ese teléfono (CC-1403).
-- De los que ya había no se sabe su sesión, y ninguna los podría callar: se quitan y la persona los activa otra vez.
DELETE FROM push_subscriptions;
--> statement-breakpoint
ALTER TABLE push_subscriptions ADD COLUMN session_id text REFERENCES auth_sessions ON DELETE CASCADE;
--> statement-breakpoint
CREATE INDEX push_subscriptions_session_idx ON push_subscriptions (session_id);
