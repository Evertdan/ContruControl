-- Fuera de borrador, lo que dice una estimación no cambia. La primera firma guarda, además, el contenido completo que se firmó (CC-902).
ALTER TABLE estimates ADD COLUMN signed_content jsonb;
--> statement-breakpoint
CREATE FUNCTION protect_estimate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'draft' AND (TG_OP = 'DELETE'
    OR (NEW.project_id, NEW.issue_date, NEW.due_date, NEW.notes, NEW.rounding_cents, NEW.subtotal_cents, NEW.amortization_rate, NEW.amortization_cents, NEW.tax_rate, NEW.tax_cents, NEW.total_cents)
      IS DISTINCT FROM (OLD.project_id, OLD.issue_date, OLD.due_date, OLD.notes, OLD.rounding_cents, OLD.subtotal_cents, OLD.amortization_rate, OLD.amortization_cents, OLD.tax_rate, OLD.tax_cents, OLD.total_cents)
    OR (NEW.status <> 'draft' AND OLD.signed_content IS NOT NULL AND (NEW.signed_content, NEW.content_hash) IS DISTINCT FROM (OLD.signed_content, OLD.content_hash))) THEN
    RAISE EXCEPTION 'ESTIMATE_IS_FIXED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
CREATE TRIGGER estimate_fixed BEFORE UPDATE OR DELETE ON estimates FOR EACH ROW EXECUTE FUNCTION protect_estimate();
--> statement-breakpoint
CREATE FUNCTION protect_estimate_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM estimates WHERE id IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD.estimate_id END, CASE WHEN TG_OP <> 'DELETE' THEN NEW.estimate_id END) AND status <> 'draft') THEN
    RAISE EXCEPTION 'ESTIMATE_IS_FIXED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
CREATE TRIGGER estimate_item_fixed BEFORE INSERT OR UPDATE OR DELETE ON estimate_items FOR EACH ROW EXECUTE FUNCTION protect_estimate_item();
--> statement-breakpoint
-- Una firma solo se anula, y una sola vez.
CREATE FUNCTION protect_estimate_signature() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.voided_at IS NOT NULL OR (NEW.estimate_id, NEW.party, NEW.signer_name, NEW.signature_file_id, NEW.content_hash, NEW.signed_at)
      IS DISTINCT FROM (OLD.estimate_id, OLD.party, OLD.signer_name, OLD.signature_file_id, OLD.content_hash, OLD.signed_at) THEN
    RAISE EXCEPTION 'SIGNATURE_IS_FIXED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER estimate_signature_fixed BEFORE UPDATE OR DELETE ON estimate_signatures FOR EACH ROW EXECUTE FUNCTION protect_estimate_signature();
--> statement-breakpoint
ALTER TABLE estimate_signatures ADD CONSTRAINT estimate_signatures_signature_file_id_key UNIQUE (signature_file_id);
--> statement-breakpoint
CREATE INDEX estimates_signed_pdf ON estimates (organization_id, signed_pdf_file_id) WHERE signed_pdf_file_id IS NOT NULL;
