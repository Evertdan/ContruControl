-- A qué cliente del proveedor de cobros pertenecía una empresa borrada: solo sus cobros se pueden agregar después (CC-1004).
ALTER TABLE kept_billing DROP CONSTRAINT kept_billing_kind_check, ADD CONSTRAINT kept_billing_kind_check CHECK (kind IN ('consent','payment','customer'));
--> statement-breakpoint
CREATE FUNCTION keep_customer() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO kept_billing (id, company_id, company_name, kind, record)
  SELECT OLD.id, o.id, o.name, 'customer', jsonb_build_object('provider_customer_id', OLD.provider_customer_id) FROM organizations o WHERE o.id = OLD.organization_id;
  RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER keep_billing BEFORE DELETE ON subscriptions FOR EACH ROW WHEN (is_erasing() AND OLD.provider_customer_id IS NOT NULL) EXECUTE FUNCTION keep_customer();
--> statement-breakpoint
DROP FUNCTION keep_late_payments(uuid, jsonb);
--> statement-breakpoint
-- La app la usa con lo que dice el proveedor. Solo agrega cobros completos, una vez, a una empresa que borramos y nombrando a su cliente. Falso si no lo es.
CREATE FUNCTION keep_late_payments(erased uuid, customer text, payments jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  company text;
  p record;
BEGIN
  SELECT c.name INTO company FROM closed_accounts c JOIN kept_billing k ON k.company_id = c.id AND k.kind = 'customer' AND k.record ->> 'provider_customer_id' = customer
  WHERE c.id = erased AND NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = c.id);
  IF NOT FOUND THEN RETURN false; END IF;
  FOR p IN SELECT * FROM jsonb_to_recordset(payments) AS x(provider_invoice_id text, subtotal_cents bigint, tax_cents bigint, total_cents bigint, paid_at timestamptz, period_starts_at timestamptz, period_ends_at timestamptz) LOOP
    IF (p.provider_invoice_id <> '' AND p.subtotal_cents >= 0 AND p.tax_cents >= 0 AND p.total_cents > 0 AND p.total_cents = p.subtotal_cents + p.tax_cents AND num_nulls(p.paid_at, p.period_starts_at, p.period_ends_at) = 0) IS NOT TRUE THEN
      RAISE EXCEPTION 'INVALID_PAYMENT' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO kept_billing (id, company_id, company_name, kind, record)
    VALUES (gen_random_uuid(), erased, company, 'payment', to_jsonb(p) || jsonb_build_object('created_by', 'system', 'created_at', now()))
    ON CONFLICT ((record ->> 'provider_invoice_id')) WHERE kind = 'payment' DO NOTHING;
  END LOOP;
  RETURN true;
END $$;
