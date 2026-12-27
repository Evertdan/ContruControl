-- Tables of docs/03-modelo-de-datos.md. tests/integration/schema.test.ts compares them.
CREATE TABLE organizations (
  id uuid PRIMARY KEY,
  clerk_org_id text NOT NULL UNIQUE,
  name text NOT NULL,
  company_type text,
  tax_regime text,
  rfc text,
  address text,
  phone text,
  logo_file_id uuid,
  timezone text NOT NULL DEFAULT 'America/Mexico_City',
  document_currency char(3) NOT NULL DEFAULT 'MXN',
  document_header_text text,
  document_footer_text text,
  document_primary_color text NOT NULL DEFAULT '#F58220',
  tax_rate numeric(9,6) NOT NULL DEFAULT 0.16,
  auto_approve_limit_cents bigint NOT NULL DEFAULT 200000,
  manager_approve_limit_cents bigint NOT NULL DEFAULT 2000000,
  progress_gap_alert numeric(9,6) NOT NULL DEFAULT 0.10,
  quote_validity_days integer NOT NULL DEFAULT 30 CHECK (quote_validity_days > 0),
  closure_requested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (auto_approve_limit_cents >= 0 AND manager_approve_limit_cents >= auto_approve_limit_cents)
);

-- Preferencias personales: no pertenecen a una empresa.
CREATE TABLE user_settings (
  user_id text PRIMARY KEY,
  name text NOT NULL,
  phone text,
  photo_url text,
  signature_png bytea,
  language text NOT NULL DEFAULT 'es' CHECK (language IN ('es','en')),
  timezone text NOT NULL DEFAULT 'America/Mexico_City',
  theme text NOT NULL DEFAULT 'light' CHECK (theme IN ('light','dark','auto')),
  push_notifications boolean NOT NULL DEFAULT true,
  email_notifications boolean NOT NULL DEFAULT true,
  notification_types jsonb NOT NULL DEFAULT '["receivables","approvals","projects","stock","attendance","equipment"]',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Un registro por navegador que aceptó avisos. Es de la persona, no de una empresa.
CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY,
  user_id text NOT NULL,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Evita procesar dos veces el mismo aviso de Clerk o del proveedor de cobros.
CREATE TABLE webhook_events (
  provider text NOT NULL CHECK (provider IN ('clerk','billing')),
  event_id text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  PRIMARY KEY (provider, event_id)
);

-- Plantilla de columnas comunes. Se elimina al final.
-- Tools for migrations only; the app role has no access to this schema.
CREATE SCHEMA maintenance;
CREATE TABLE maintenance.base (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (organization_id, id)
);

CREATE TABLE team_members (LIKE maintenance.base INCLUDING ALL,
  user_id text,
  email text NOT NULL,
  name text,
  role text NOT NULL CHECK (role IN ('admin','manager','resident','accountant')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','revoked')),
  invited_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  revoked_at timestamptz,
  last_access_at timestamptz,
  UNIQUE (organization_id, email),
  UNIQUE (organization_id, user_id)
);

CREATE TABLE folio_counters (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  prefix text NOT NULL,
  year integer NOT NULL,
  last_value integer NOT NULL,
  PRIMARY KEY (organization_id, prefix, year)
);

CREATE TABLE files (LIKE maintenance.base INCLUDING ALL,
  storage_key text NOT NULL UNIQUE,
  thumbnail_key text,
  original_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0),
  sha256 text,
  width integer,
  height integer,
  captured_at timestamptz,
  latitude numeric(9,6) CHECK (latitude BETWEEN -90 AND 90),
  longitude numeric(9,6) CHECK (longitude BETWEEN -180 AND 180),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ready','failed'))
);

-- Une archivos con cualquier registro: gasto, bitácora, recepción, falla.
CREATE TABLE file_links (LIKE maintenance.base INCLUDING ALL,
  file_id uuid NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  position integer NOT NULL DEFAULT 0,
  UNIQUE (file_id, entity_type, entity_id),
  FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id)
);

CREATE TABLE audit_log (LIKE maintenance.base INCLUDING ALL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  project_id uuid,
  summary text NOT NULL,
  changes jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE notifications (LIKE maintenance.base INCLUDING ALL,
  user_id text NOT NULL,
  type text NOT NULL CHECK (type IN ('receivables','approvals','projects','stock','attendance','equipment')),
  severity text NOT NULL CHECK (severity IN ('critical','warning','info')),
  title text NOT NULL,
  body text,
  entity_type text,
  entity_id uuid,
  dedupe_key text NOT NULL,
  read_at timestamptz,
  resolved_at timestamptz,
  UNIQUE (organization_id, user_id, dedupe_key)
);

CREATE TABLE subscriptions (LIKE maintenance.base INCLUDING ALL,
  plan text NOT NULL CHECK (plan IN ('trial','independent','builder','company')),
  status text NOT NULL CHECK (status IN ('trialing','active','past_due','read_only','cancelled')),
  provider_customer_id text,
  provider_subscription_id text UNIQUE,
  trial_ends_at timestamptz,
  current_period_ends_at timestamptz,
  grace_ends_at timestamptz,
  UNIQUE (organization_id)
);

CREATE FUNCTION touch_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  NEW.version := OLD.version + 1;
  RETURN NEW;
END $$;

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_RECORD' USING ERRCODE = 'restrict_violation';
END $$;

-- Applies the common rules of guide 03 to every table that still lacks them.
-- Each migration that creates tables ends with: CALL maintenance.apply_common_rules();
CREATE PROCEDURE maintenance.apply_common_rules() LANGUAGE plpgsql AS $$
DECLARE t regclass;
BEGIN
  FOR t IN
    SELECT c.oid FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'version' AND NOT a.attisdropped
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
      AND NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = c.oid AND g.tgname IN ('touch','no_change'))
  LOOP
    EXECUTE format('ALTER TABLE %s ADD FOREIGN KEY (organization_id) REFERENCES organizations(id)', t);
    IF t::text IN ('audit_log','cost_entries','stock_movements','daily_log_notes','product_prices','asset_events','sync_operations') THEN
      EXECUTE format('CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION forbid_change()', t);
    ELSE
      EXECUTE format('CREATE TRIGGER touch BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION touch_row()', t);
    END IF;
  END LOOP;

  FOR t IN
    SELECT c.oid FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = c.oid)
  LOOP
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant ON %s USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid)$p$, t);
  END LOOP;
END $$;

CALL maintenance.apply_common_rules();
