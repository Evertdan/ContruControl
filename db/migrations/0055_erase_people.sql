-- La prueba de que una persona aceptó los términos, cuando su cuenta ya no existe (CC-1405): términos, punto 19.
-- Solo la escribe `erase_organization`. Sin una regla que lo permita, la app no la lee ni la cambia.
CREATE TABLE kept_acceptances (
  user_id text PRIMARY KEY,
  closed_account_id uuid NOT NULL REFERENCES closed_accounts(id),
  name text NOT NULL,
  email text NOT NULL,
  terms_version text NOT NULL,
  terms_accepted_at timestamptz NOT NULL,
  terms_ip text,
  terms_hash text,
  erased_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE kept_acceptances ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Borra una empresa cuyo cierre se pidió hace 30 días o más (CC-1405). La app no puede borrar lo que es evidencia:
-- esta función, del dueño de las tablas, es la única que lo hace, comprueba el plazo por su cuenta y deja la constancia.
-- Con la empresa se va la cuenta de cada persona que no esté en otra.
CREATE OR REPLACE FUNCTION erase_organization(erased uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
  waiting regclass[];
  ready regclass[];
  t regclass;
  people text[];
  person text;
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
  -- Su gente, también la que ya no estaba. Una invitación sin aceptar no prueba nada: el correo pudo ser un error.
  SELECT array_agg(DISTINCT user_id) INTO people FROM team_members WHERE organization_id = erased AND user_id IS NOT NULL;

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

  -- Quien está entrando a otra empresa también toma su cuenta (`holdPerson`): o se le espera y se queda, o llega tarde y no entra.
  PERFORM 1 FROM auth_users WHERE id = ANY (people) ORDER BY id FOR UPDATE;
  FOREACH person IN ARRAY coalesce(people, '{}') LOOP
    -- Así la regla `own_membership` deja ver sus lugares en las demás empresas. Con uno, aunque ya no trabaje ahí, su cuenta sigue.
    PERFORM set_config('app.user_id', person, true);
    CONTINUE WHEN EXISTS (SELECT 1 FROM team_members WHERE user_id = person);
    INSERT INTO kept_acceptances (user_id, closed_account_id, name, email, terms_version, terms_accepted_at, terms_ip, terms_hash)
    SELECT id, erased, name, email, terms_version, terms_accepted_at, terms_ip, terms_hash FROM auth_users WHERE id = person AND email_verified;
    DELETE FROM auth_verifications v WHERE v.value = person OR EXISTS (SELECT 1 FROM auth_users u WHERE u.id = person AND right(v.identifier, length(u.email) + 5) = '-otp-' || u.email);
    DELETE FROM push_subscriptions WHERE user_id = person;
    DELETE FROM user_settings WHERE user_id = person;
    DELETE FROM auth_users WHERE id = person; -- con sus sesiones, contraseñas y segundo paso
  END LOOP;
END $$;
