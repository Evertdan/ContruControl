-- Lo que hace falta para cobrar los planes (CC-1004). Las tarjetas nunca llegan aquí: las guarda el proveedor.
-- Reloj de las consultas al proveedor de cobros. `provider_turn` es cuándo se guardó la última: si alguien guardó algo después de que
-- otra consulta empezó, esa consulta se repite. Así, lo guardado siempre se leyó después que todo lo guardado antes.
CREATE SEQUENCE billing_turns;
--> statement-breakpoint
ALTER TABLE subscriptions
  ADD COLUMN provider_checkout_id text,
  ADD COLUMN provider_checkout_url text,
  ADD COLUMN checkout_consent_id uuid,
  ADD COLUMN provider_turn bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT subscriptions_provider_customer_id_key UNIQUE (provider_customer_id);
--> statement-breakpoint
-- El permiso para cobrar cada mes, como lo leyó quien lo dio.
CREATE TABLE subscription_consents (LIKE maintenance.base INCLUDING ALL,
  plan text NOT NULL CHECK (plan IN ('independent','builder','company')),
  subtotal_cents bigint NOT NULL CHECK (subtotal_cents > 0),
  tax_cents bigint NOT NULL CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents > 0 AND total_cents = subtotal_cents + tax_cents),
  frequency text NOT NULL CHECK (frequency IN ('month')),
  first_charge_at timestamptz,
  accepted_text text NOT NULL,
  ip_address text NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);
--> statement-breakpoint
-- Un renglón por cobro confirmado por el proveedor.
CREATE TABLE subscription_payments (LIKE maintenance.base INCLUDING ALL,
  provider_invoice_id text NOT NULL UNIQUE,
  subtotal_cents bigint NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents bigint NOT NULL CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents > 0 AND total_cents = subtotal_cents + tax_cents),
  paid_at timestamptz NOT NULL,
  period_starts_at timestamptz NOT NULL,
  period_ends_at timestamptz NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES organizations(id)
);
CREATE INDEX subscription_payments_by_date ON subscription_payments (organization_id, paid_at DESC);
--> statement-breakpoint
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON subscription_consents FOR EACH ROW WHEN (NOT is_erasing()) EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON subscription_payments FOR EACH ROW WHEN (NOT is_erasing()) EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CALL maintenance.apply_common_rules();
--> statement-breakpoint
-- Lo que conservamos 10 años de una empresa que se borró: el permiso para cobrar, como lo leyó, y sus cobros. Solo lo escribe
-- el borrado, del dueño de las tablas. Sin una regla que lo permita, la app no lo lee ni lo cambia.
-- No lleva `organization_id`: las tablas con esa columna se borran con la empresa.
CREATE TABLE kept_billing (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  company_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('consent','payment')),
  record jsonb NOT NULL,
  kept_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE kept_billing ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE FUNCTION keep_billing() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO kept_billing (id, company_id, company_name, kind, record)
  SELECT OLD.id, o.id, o.name, TG_ARGV[0], to_jsonb(OLD) - ARRAY['id','organization_id','updated_at','version','ip_address'] FROM organizations o WHERE o.id = OLD.organization_id;
  RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER keep_billing BEFORE DELETE ON subscription_consents FOR EACH ROW WHEN (is_erasing()) EXECUTE FUNCTION keep_billing('consent');
--> statement-breakpoint
CREATE TRIGGER keep_billing BEFORE DELETE ON subscription_payments FOR EACH ROW WHEN (is_erasing()) EXECUTE FUNCTION keep_billing('payment');
--> statement-breakpoint
-- Una empresa con un plan vivo en el proveedor no se borra: se le seguiría cobrando.
CREATE FUNCTION forbid_alive_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'PLAN_STILL_ALIVE' USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER alive_plan BEFORE DELETE ON subscriptions FOR EACH ROW WHEN (OLD.provider_subscription_id IS NOT NULL) EXECUTE FUNCTION forbid_alive_plan();
--> statement-breakpoint
-- Un cobro que el proveedor confirma cuando la empresa ya no existe también se conserva, una sola vez. Falso si no es una que borramos.
CREATE UNIQUE INDEX kept_payments ON kept_billing ((record ->> 'provider_invoice_id')) WHERE kind = 'payment';
--> statement-breakpoint
CREATE FUNCTION keep_late_payments(erased uuid, payments jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO kept_billing (id, company_id, company_name, kind, record)
  SELECT gen_random_uuid(), c.id, c.name, 'payment', to_jsonb(p) || jsonb_build_object('created_by', 'system', 'created_at', now())
  FROM closed_accounts c, jsonb_to_recordset(payments) AS p(provider_invoice_id text, subtotal_cents bigint, tax_cents bigint, total_cents bigint, paid_at timestamptz, period_starts_at timestamptz, period_ends_at timestamptz)
  WHERE c.id = erased AND NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = c.id)
  ON CONFLICT ((record ->> 'provider_invoice_id')) WHERE kind = 'payment' DO NOTHING;
  RETURN EXISTS (SELECT 1 FROM closed_accounts c WHERE c.id = erased AND NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = c.id));
END $$;
