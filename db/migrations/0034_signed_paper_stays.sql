-- El documento firmado en papel no se reemplaza sin regresar la estimación a borrador.
CREATE OR REPLACE FUNCTION protect_estimate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'draft' AND (TG_OP = 'DELETE'
    OR (NEW.project_id, NEW.issue_date, NEW.due_date, NEW.notes, NEW.rounding_cents, NEW.subtotal_cents, NEW.amortization_rate, NEW.amortization_cents, NEW.tax_rate, NEW.tax_cents, NEW.total_cents)
      IS DISTINCT FROM (OLD.project_id, OLD.issue_date, OLD.due_date, OLD.notes, OLD.rounding_cents, OLD.subtotal_cents, OLD.amortization_rate, OLD.amortization_cents, OLD.tax_rate, OLD.tax_cents, OLD.total_cents)
    OR (NEW.status <> 'draft' AND OLD.signed_content IS NOT NULL AND (NEW.signed_content, NEW.content_hash) IS DISTINCT FROM (OLD.signed_content, OLD.content_hash))
    OR (NEW.status <> 'draft' AND OLD.signed_pdf_file_id IS NOT NULL AND NEW.signed_pdf_file_id IS DISTINCT FROM OLD.signed_pdf_file_id)) THEN
    RAISE EXCEPTION 'ESTIMATE_IS_FIXED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
