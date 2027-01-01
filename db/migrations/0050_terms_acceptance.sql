-- La aceptación de los términos y del aviso de privacidad se demuestra con versión, texto, fecha, persona y dirección IP, y no se cambia (CC-101).
-- `terms_hash` es el SHA-256 del texto que se mostró, con sus datos. Sin dirección ni texto: aceptó antes de guardarlos.
ALTER TABLE auth_users
  ADD COLUMN terms_ip text,
  ADD COLUMN terms_hash text,
  ADD COLUMN accepts_promotions boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE TRIGGER keep_acceptance BEFORE UPDATE ON auth_users FOR EACH ROW
  WHEN ((OLD.id, OLD.terms_version, OLD.terms_accepted_at, OLD.terms_ip, OLD.terms_hash) IS DISTINCT FROM (NEW.id, NEW.terms_version, NEW.terms_accepted_at, NEW.terms_ip, NEW.terms_hash)
    OR (OLD.email_verified AND NOT NEW.email_verified)) EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
-- Una cuenta verificada no se borra, porque otra con el mismo correo reemplazaría su aceptación. Un registro sin verificar sí.
CREATE FUNCTION keep_verified_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.email_verified THEN RAISE EXCEPTION 'IMMUTABLE_RECORD' USING ERRCODE = 'restrict_violation'; END IF;
  RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER keep_verified_account BEFORE DELETE ON auth_users FOR EACH ROW WHEN (NOT is_erasing()) EXECUTE FUNCTION keep_verified_account();
