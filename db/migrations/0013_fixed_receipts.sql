-- Un recibo guarda lo que se calculó al cerrar. Su firma y su pago se registran una sola vez, y sus días ya no cambian (CC-803).
CREATE FUNCTION protect_payroll_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR (NEW.period_id, NEW.employee_id, NEW.full_days, NEW.half_days, NEW.overtime_hours, NEW.gross_cents, NEW.deductions_cents, NEW.net_cents)
      IS DISTINCT FROM (OLD.period_id, OLD.employee_id, OLD.full_days, OLD.half_days, OLD.overtime_hours, OLD.gross_cents, OLD.deductions_cents, OLD.net_cents)
    OR (OLD.signed_at IS NOT NULL AND (NEW.signed_at, NEW.signature_file_id) IS DISTINCT FROM (OLD.signed_at, OLD.signature_file_id))
    OR (NEW.paid_at IS NOT NULL AND NEW.signed_at IS NULL)
    OR (OLD.paid_at IS NOT NULL AND NEW.paid_at IS DISTINCT FROM OLD.paid_at) THEN
    RAISE EXCEPTION 'RECEIPT_IS_FIXED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payroll_item_fixed BEFORE UPDATE OR DELETE ON payroll_items FOR EACH ROW EXECUTE FUNCTION protect_payroll_item();
--> statement-breakpoint
CREATE FUNCTION protect_signed_day() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM payroll_items WHERE id IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD.payroll_item_id END, CASE WHEN TG_OP <> 'DELETE' THEN NEW.payroll_item_id END) AND (signed_at IS NOT NULL OR paid_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'RECEIPT_IS_FIXED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
CREATE TRIGGER attendance_signed BEFORE INSERT OR UPDATE OR DELETE ON attendance FOR EACH ROW EXECUTE FUNCTION protect_signed_day();
--> statement-breakpoint
-- Una firma es de un solo recibo.
ALTER TABLE payroll_items ADD CONSTRAINT payroll_items_signature_file_id_key UNIQUE (signature_file_id);
