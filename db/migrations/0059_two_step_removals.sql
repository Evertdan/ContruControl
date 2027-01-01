-- Solicitudes a soporte para quitar los dos pasos a quien perdió su teléfono y sus códigos (CC-107). Son de la persona, no de una empresa.
-- Con `two_factor_id`, una solicitud no alcanza a los dos pasos que la persona active después.
CREATE TABLE auth_two_step_removals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  two_factor_id text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  applied_at timestamptz CHECK (applied_at >= requested_at + interval '72 hours'),
  told_at timestamptz,
  CHECK (cancelled_at IS NULL OR applied_at IS NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX auth_two_step_removals_open_idx ON auth_two_step_removals (two_factor_id) WHERE cancelled_at IS NULL;
--> statement-breakpoint
-- La app no adelanta la espera ni vuelve a abrir una solicitud que terminó.
CREATE TRIGGER starts_now BEFORE INSERT ON auth_two_step_removals FOR EACH ROW WHEN (NEW.requested_at <> now() OR num_nonnulls(NEW.cancelled_at, NEW.applied_at, NEW.told_at) > 0) EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CREATE TRIGGER keep_removal BEFORE UPDATE ON auth_two_step_removals FOR EACH ROW
  WHEN ((OLD.id, OLD.user_id, OLD.two_factor_id, OLD.requested_at) IS DISTINCT FROM (NEW.id, NEW.user_id, NEW.two_factor_id, NEW.requested_at)
    OR NEW.applied_at > now() OR OLD.cancelled_at IS NOT NULL OR OLD.told_at IS NOT NULL OR (OLD.applied_at IS NOT NULL AND NEW.applied_at IS DISTINCT FROM OLD.applied_at)) EXECUTE FUNCTION forbid_change();
