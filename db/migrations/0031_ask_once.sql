-- La empresa y la persona se leen una vez por consulta y no una vez por fila: con un año de datos eran miles (CC-1404).
DO $$ DECLARE t regclass; rules text := pg_get_functiondef('maintenance.apply_common_rules()'::regprocedure);
  per_row CONSTANT text := $q$(organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)$q$;
  once CONSTANT text := $q$(organization_id = (SELECT nullif(current_setting('app.organization_id', true), '')::uuid))$q$;
BEGIN
  FOR t IN SELECT polrelid FROM pg_policy WHERE polname = 'tenant' AND polrelid IN (SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace) LOOP
    EXECUTE format('ALTER POLICY tenant ON %s USING ', t) || once;
  END LOOP;
  IF position(per_row IN rules) = 0 THEN RAISE EXCEPTION 'La regla de las tablas nuevas cambió: revisa esta migración'; END IF;
  EXECUTE replace(rules, per_row, once);
END $$;
--> statement-breakpoint
ALTER POLICY own_membership ON team_members USING (user_id = (SELECT nullif(current_setting('app.user_id', true), '')));
--> statement-breakpoint
-- El avance y el dinero de cada obra se suman por obra en el inicio y en la lista.
CREATE INDEX budget_items_by_project ON budget_items (project_id);
--> statement-breakpoint
CREATE INDEX purchase_orders_by_project ON purchase_orders (project_id, status);
--> statement-breakpoint
CREATE INDEX transactions_by_kind ON transactions (organization_id, project_id, type, status);
