-- Las fotos de una bitácora cerrada quedan tan bloqueadas como sus registros (CC-704).
CREATE FUNCTION protect_closed_log_file() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE logs uuid[] := ARRAY[]::uuid[];
BEGIN
  IF TG_OP <> 'DELETE' AND NEW.entity_type = 'daily_log' THEN logs := logs || NEW.entity_id; END IF;
  IF TG_OP <> 'INSERT' AND OLD.entity_type = 'daily_log' THEN logs := logs || OLD.entity_id; END IF;
  PERFORM 1 FROM daily_logs WHERE id = ANY (logs) ORDER BY id FOR SHARE;
  IF EXISTS (SELECT 1 FROM daily_logs WHERE id = ANY (logs) AND status = 'closed') THEN
    RAISE EXCEPTION 'DAILY_LOG_CLOSED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
--> statement-breakpoint
CREATE TRIGGER daily_log_file_closed BEFORE INSERT OR UPDATE OR DELETE ON file_links FOR EACH ROW EXECUTE FUNCTION protect_closed_log_file();
--> statement-breakpoint
-- Un archivo registrado es evidencia: su contenido, autor, fecha y lugar no cambian.
CREATE FUNCTION protect_file() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.created_by, NEW.original_name, NEW.mime_type, NEW.size_bytes, NEW.sha256, NEW.captured_at, NEW.latitude, NEW.longitude)
    IS DISTINCT FROM (OLD.created_by, OLD.original_name, OLD.mime_type, OLD.size_bytes, OLD.sha256, OLD.captured_at, OLD.latitude, OLD.longitude)
    OR (OLD.status = 'ready' AND (NEW.status, NEW.storage_key) IS DISTINCT FROM (OLD.status, OLD.storage_key)) THEN
    RAISE EXCEPTION 'FILE_IS_EVIDENCE' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER file_evidence BEFORE UPDATE ON files FOR EACH ROW EXECUTE FUNCTION protect_file();
