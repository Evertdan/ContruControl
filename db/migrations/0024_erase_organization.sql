-- Solo `erase_organization` borra evidencia. El ajuste lo puede escribir cualquiera; ser el dueño de las tablas, no.
CREATE FUNCTION is_erasing() RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(current_setting('app.erasing', true) = 'on' AND current_user = (
    SELECT pg_get_userbyid(relowner) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = 'organizations'), false)
$$;
--> statement-breakpoint
-- La fecha del cierre es la del día en que se pide: la app no puede adelantarla para borrar antes.
CREATE FUNCTION protect_closure_date() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.closure_requested_at IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.closure_requested_at IS DISTINCT FROM OLD.closure_requested_at)
    AND current_user <> (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = TG_RELID) THEN
    NEW.closure_requested_at := now();
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER closure_date BEFORE INSERT OR UPDATE OF closure_requested_at ON organizations FOR EACH ROW EXECUTE FUNCTION protect_closure_date();
--> statement-breakpoint
-- Una tabla temporal con el nombre de otra podría engañar a las protecciones.
DO $$ BEGIN EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database()); END $$;
--> statement-breakpoint
-- Borra una empresa cuyo cierre se pidió hace 30 días o más (CC-1405). La app no puede borrar lo que es evidencia:
-- esta función, del dueño de las tablas, es la única que lo hace, y comprueba el plazo por su cuenta.
CREATE FUNCTION erase_organization(erased uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
  waiting regclass[];
  ready regclass[];
  t regclass;
BEGIN
  PERFORM 1 FROM organizations WHERE id = erased AND closure_requested_at <= now() - interval '30 days' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CLOSURE_NOT_DUE' USING ERRCODE = 'restrict_violation'; END IF;
  PERFORM set_config('app.organization_id', erased::text, true), set_config('app.erasing', 'on', true);
  UPDATE organizations SET logo_file_id = NULL WHERE id = erased;

  SELECT array_agg(c.oid::regclass ORDER BY c.oid) INTO waiting
  FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r';
  WHILE cardinality(waiting) > 0 LOOP
    -- Primero las tablas a las que ya ninguna otra apunta.
    SELECT array_agg(one) INTO ready FROM unnest(waiting) one
    WHERE NOT EXISTS (SELECT 1 FROM pg_constraint f WHERE f.contype = 'f' AND f.confrelid = one AND f.conrelid <> one AND f.conrelid = ANY (waiting::oid[]));
    IF ready IS NULL THEN RAISE EXCEPTION 'Las tablas % se apuntan entre sí', waiting; END IF;
    FOREACH t IN ARRAY ready LOOP
      EXECUTE format('DELETE FROM %s WHERE organization_id = $1', t) USING erased;
    END LOOP;
    SELECT coalesce(array_agg(one), '{}') INTO waiting FROM unnest(waiting) one WHERE one <> ALL (ready);
  END LOOP;
  DELETE FROM organizations WHERE id = erased;
END $$;
--> statement-breakpoint
-- Las protecciones contra borrar dejan pasar ese borrado. Así no hay que apagarlas, que haría esperar a las demás empresas.
DO $$
DECLARE d text;
BEGIN
  FOR d IN SELECT pg_get_triggerdef(g.oid) FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
    WHERE c.relnamespace = 'public'::regnamespace AND NOT g.tgisinternal AND g.tgtype & 8 = 8 -- 8: DELETE
  LOOP
    EXECUTE replace(replace(d, 'CREATE TRIGGER', 'CREATE OR REPLACE TRIGGER'), ' EXECUTE FUNCTION', ' WHEN (NOT is_erasing()) EXECUTE FUNCTION');
  END LOOP;
END $$;
