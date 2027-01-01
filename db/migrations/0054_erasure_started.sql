-- Desde aquí el cierre ya no se puede cancelar: sus archivos pueden faltar (CC-1405).
ALTER TABLE organizations ADD COLUMN erasure_started_at timestamptz,
  ADD CONSTRAINT erasure_needs_closure CHECK (erasure_started_at IS NULL OR (closure_requested_at IS NOT NULL AND closure_requested_by IS NOT NULL));
--> statement-breakpoint
-- Los archivos de una empresa borrada se buscan hasta que no quede ninguno y haya pasado un día: una subida puede terminar después.
ALTER TABLE closed_accounts ADD COLUMN files_erased_at timestamptz;
--> statement-breakpoint
-- La app no lee `closed_accounts`: solo sabe de qué empresas, que ya no existen, faltan archivos por borrar.
CREATE FUNCTION files_to_erase() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.id FROM closed_accounts c WHERE c.files_erased_at IS NULL AND NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = c.id) ORDER BY c.erased_at;
$$;
--> statement-breakpoint
CREATE FUNCTION files_erased(erased uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE closed_accounts SET files_erased_at = now() WHERE id = erased AND files_erased_at IS NULL AND erased_at <= now() - interval '1 day';
$$;
