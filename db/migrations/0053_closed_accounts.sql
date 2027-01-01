-- Quién pidió el cierre: sin eso no se borra, porque la constancia lo dice (CC-1405).
ALTER TABLE organizations ADD COLUMN closure_requested_by text;
--> statement-breakpoint
-- Los avisos del cierre son de la cuenta: nadie los puede silenciar.
ALTER TABLE notifications DROP CONSTRAINT notifications_type_check, ADD CONSTRAINT notifications_type_check CHECK (type IN ('receivables','approvals','projects','stock','attendance','equipment','account'));
--> statement-breakpoint
-- La constancia de un borrado. Solo la escribe `erase_organization`, del dueño de las tablas. Sin una regla que lo permita, la app no la lee ni la cambia.
-- No lleva `organization_id`: la empresa ya no existe, y las tablas con esa columna se borran con ella.
CREATE TABLE closed_accounts (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  requested_at timestamptz NOT NULL,
  requested_by text NOT NULL,
  requested_by_name text,
  requested_by_email text,
  erased_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE closed_accounts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Borra una empresa cuyo cierre se pidió hace 30 días o más (CC-1405). La app no puede borrar lo que es evidencia:
-- esta función, del dueño de las tablas, es la única que lo hace, comprueba el plazo por su cuenta y deja la constancia.
CREATE OR REPLACE FUNCTION erase_organization(erased uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
  waiting regclass[];
  ready regclass[];
  t regclass;
BEGIN
  PERFORM 1 FROM organizations WHERE id = erased AND closure_requested_at <= now() - interval '30 days' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CLOSURE_NOT_DUE' USING ERRCODE = 'restrict_violation'; END IF;
  PERFORM set_config('app.organization_id', erased::text, true), set_config('app.erasing', 'on', true);
  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = erased AND closure_requested_by IS NOT NULL) THEN RAISE EXCEPTION 'CLOSURE_WITHOUT_REQUESTER' USING ERRCODE = 'restrict_violation'; END IF;
  INSERT INTO closed_accounts (id, name, requested_at, requested_by, requested_by_name, requested_by_email)
  SELECT o.id, o.name, o.closure_requested_at, o.closure_requested_by, coalesce(nullif(s.name, ''), m.name), m.email
  FROM organizations o LEFT JOIN team_members m ON m.organization_id = o.id AND m.user_id = o.closure_requested_by LEFT JOIN user_settings s ON s.user_id = o.closure_requested_by
  WHERE o.id = erased;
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
