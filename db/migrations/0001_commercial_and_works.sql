---------------------------------------------------------------- Comercial
CREATE TABLE clients (LIKE maintenance.base INCLUDING ALL,
  name text NOT NULL CHECK (length(name) >= 2),
  contact_name text NOT NULL,
  phone text NOT NULL,
  email text,
  address text,
  city text,
  rfc text,
  notes text CHECK (length(notes) <= 500),
  archived_at timestamptz
);

CREATE TABLE concepts (LIKE maintenance.base INCLUDING ALL,
  name text NOT NULL,
  category text NOT NULL,
  unit text NOT NULL,
  cost_cents bigint NOT NULL CHECK (cost_cents >= 0),
  archived_at timestamptz
);

CREATE TABLE quote_templates (LIKE maintenance.base INCLUDING ALL,
  name text NOT NULL,
  description text,
  archived_at timestamptz
);

-- cantidad = fixed_quantity + per_m2 * m2 + per_level * niveles
CREATE TABLE quote_template_items (LIKE maintenance.base INCLUDING ALL,
  template_id uuid NOT NULL,
  concept_id uuid NOT NULL,
  fixed_quantity numeric(14,4) NOT NULL DEFAULT 0,
  per_m2 numeric(14,6) NOT NULL DEFAULT 0,
  per_level numeric(14,6) NOT NULL DEFAULT 0,
  position integer NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, template_id) REFERENCES quote_templates(organization_id, id),
  FOREIGN KEY (organization_id, concept_id) REFERENCES concepts(organization_id, id)
);

CREATE TABLE quotes (LIKE maintenance.base INCLUDING ALL,
  folio text,
  client_id uuid,
  project_name text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','rejected','expired','cancelled')),
  surface_m2 numeric(14,4),
  levels integer,
  validity_days integer NOT NULL DEFAULT 30 CHECK (validity_days > 0),
  payment_terms text,
  advance_rate numeric(9,6) NOT NULL DEFAULT 0 CHECK (advance_rate BETWEEN 0 AND 1),
  markup_rate numeric(9,6) NOT NULL DEFAULT 0.25 CHECK (markup_rate >= 0),
  cost_cents bigint NOT NULL DEFAULT 0,
  items_cents bigint NOT NULL DEFAULT 0,
  rounding_cents bigint NOT NULL DEFAULT 0,
  -- Precio fijado desde el simulador. NULL: el subtotal es la suma de renglones.
  target_subtotal_cents bigint CHECK (target_subtotal_cents > 0),
  subtotal_cents bigint NOT NULL DEFAULT 0,
  tax_rate numeric(9,6) NOT NULL,
  tax_cents bigint NOT NULL DEFAULT 0,
  total_cents bigint NOT NULL DEFAULT 0,
  notes text,
  sent_at timestamptz,
  expires_on date,
  decided_at timestamptz,
  decision_source text CHECK (decision_source IN ('client_link','manual')),
  decision_reason text,
  UNIQUE (organization_id, folio),
  CHECK (subtotal_cents = items_cents + rounding_cents),
  CHECK (total_cents = subtotal_cents + tax_cents),
  CHECK (target_subtotal_cents IS NULL OR subtotal_cents = target_subtotal_cents),
  CHECK (status IN ('draft','cancelled') OR (folio IS NOT NULL AND client_id IS NOT NULL)),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);

CREATE TABLE quote_items (LIKE maintenance.base INCLUDING ALL,
  quote_id uuid NOT NULL,
  concept_id uuid,
  name text NOT NULL,
  category text,
  unit text NOT NULL,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  quantity_is_manual boolean NOT NULL DEFAULT false,
  unit_cost_cents bigint NOT NULL CHECK (unit_cost_cents >= 0),
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0),
  total_cents bigint NOT NULL,
  position integer NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, quote_id) REFERENCES quotes(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, concept_id) REFERENCES concepts(organization_id, id)
);

-- Solo se guarda el hash del token; el token completo aparece una vez.
CREATE TABLE quote_share_links (LIKE maintenance.base INCLUDING ALL,
  quote_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  first_viewed_at timestamptz,
  FOREIGN KEY (organization_id, quote_id) REFERENCES quotes(organization_id, id)
);

---------------------------------------------------------------- Obra
CREATE TABLE projects (LIKE maintenance.base INCLUDING ALL,
  client_id uuid NOT NULL,
  quote_id uuid UNIQUE,
  name text NOT NULL CHECK (length(name) >= 3),
  description text CHECK (length(description) <= 500),
  location text NOT NULL,
  contract_cents bigint NOT NULL CHECK (contract_cents > 0),
  -- Ajuste por redondeo heredado de la cotización; se cobra en la última estimación.
  rounding_cents bigint NOT NULL DEFAULT 0,
  tax_rate numeric(9,6) NOT NULL,
  advance_rate numeric(9,6) NOT NULL DEFAULT 0 CHECK (advance_rate BETWEEN 0 AND 1),
  start_date date NOT NULL,
  execution_days integer NOT NULL CHECK (execution_days BETWEEN 1 AND 730),
  payment_terms text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','completed','cancelled')),
  status_reason text,
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, quote_id) REFERENCES quotes(organization_id, id)
);

CREATE TABLE project_members (LIKE maintenance.base INCLUDING ALL,
  project_id uuid NOT NULL,
  team_member_id uuid NOT NULL,
  removed_at timestamptz,
  UNIQUE (project_id, team_member_id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  FOREIGN KEY (organization_id, team_member_id) REFERENCES team_members(organization_id, id)
);

-- Partida: grupo de conceptos. Todo costo de la obra se compara a este nivel.
CREATE TABLE budget_categories (LIKE maintenance.base INCLUDING ALL,
  project_id uuid NOT NULL,
  name text NOT NULL,
  -- Aumento o reducción del costo presupuestado, con motivo en audit_log.
  adjustment_cents bigint NOT NULL DEFAULT 0,
  position integer NOT NULL DEFAULT 0,
  UNIQUE (project_id, name),
  UNIQUE (organization_id, project_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

CREATE TABLE budget_items (LIKE maintenance.base INCLUDING ALL,
  project_id uuid NOT NULL,
  budget_category_id uuid NOT NULL,
  name text NOT NULL,
  unit text NOT NULL,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_cost_cents bigint NOT NULL CHECK (unit_cost_cents >= 0),
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0),
  total_cost_cents bigint NOT NULL,
  total_price_cents bigint NOT NULL,
  position integer NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  FOREIGN KEY (organization_id, project_id, budget_category_id) REFERENCES budget_categories(organization_id, project_id, id)
);

CREATE TABLE daily_logs (LIKE maintenance.base INCLUDING ALL,
  project_id uuid NOT NULL,
  folio text,
  type text NOT NULL DEFAULT 'daily' CHECK (type IN ('daily','weekly','milestone','incident','visit')),
  log_date date NOT NULL,
  weather text NOT NULL CHECK (weather IN ('sunny','cloudy','rainy','extreme')),
  workers_present integer NOT NULL DEFAULT 0 CHECK (workers_present >= 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','closed')),
  closed_at timestamptz,
  closed_by text,
  UNIQUE (organization_id, folio),
  CHECK ((status = 'closed') = (closed_at IS NOT NULL AND closed_by IS NOT NULL)),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);
CREATE UNIQUE INDEX daily_logs_one_daily ON daily_logs (project_id, log_date) WHERE type = 'daily';

-- payload por kind: ver 05-contrato-api.md
CREATE TABLE daily_log_entries (LIKE maintenance.base INCLUDING ALL,
  daily_log_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('activity','material','incident','decision','person')),
  description text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  position integer NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, daily_log_id) REFERENCES daily_logs(organization_id, id)
);

CREATE TABLE daily_log_notes (LIKE maintenance.base INCLUDING ALL,
  daily_log_id uuid NOT NULL,
  body text NOT NULL,
  FOREIGN KEY (organization_id, daily_log_id) REFERENCES daily_logs(organization_id, id)
);

CREATE TABLE estimates (LIKE maintenance.base INCLUDING ALL,
  project_id uuid NOT NULL,
  folio text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','approved','rejected','paid','cancelled')),
  issue_date date NOT NULL,
  due_date date NOT NULL,
  rounding_cents bigint NOT NULL DEFAULT 0,
  subtotal_cents bigint NOT NULL DEFAULT 0,
  amortization_rate numeric(9,6) NOT NULL DEFAULT 0 CHECK (amortization_rate BETWEEN 0 AND 1),
  amortization_cents bigint NOT NULL DEFAULT 0 CHECK (amortization_cents >= 0),
  tax_rate numeric(9,6) NOT NULL,
  tax_cents bigint NOT NULL DEFAULT 0,
  total_cents bigint NOT NULL DEFAULT 0,
  content_hash text,
  signed_pdf_file_id uuid,
  status_reason text,
  notes text,
  UNIQUE (organization_id, folio),
  CHECK (due_date >= issue_date),
  CHECK (amortization_cents <= subtotal_cents),
  CHECK (total_cents = subtotal_cents - amortization_cents + tax_cents),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  FOREIGN KEY (organization_id, signed_pdf_file_id) REFERENCES files(organization_id, id)
);

CREATE TABLE estimate_items (LIKE maintenance.base INCLUDING ALL,
  estimate_id uuid NOT NULL,
  budget_item_id uuid NOT NULL,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_price_cents bigint NOT NULL,
  total_cents bigint NOT NULL,
  UNIQUE (estimate_id, budget_item_id),
  FOREIGN KEY (organization_id, estimate_id) REFERENCES estimates(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, budget_item_id) REFERENCES budget_items(organization_id, id)
);

CREATE TABLE estimate_signatures (LIKE maintenance.base INCLUDING ALL,
  estimate_id uuid NOT NULL,
  party text NOT NULL CHECK (party IN ('client','contractor')),
  signer_name text NOT NULL,
  signature_file_id uuid NOT NULL,
  content_hash text NOT NULL,
  signed_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  FOREIGN KEY (organization_id, estimate_id) REFERENCES estimates(organization_id, id),
  FOREIGN KEY (organization_id, signature_file_id) REFERENCES files(organization_id, id)
);
CREATE UNIQUE INDEX estimate_signatures_active ON estimate_signatures (estimate_id, party) WHERE voided_at IS NULL;

CREATE FUNCTION protect_closed_log() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'closed' THEN
    RAISE EXCEPTION 'DAILY_LOG_CLOSED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER daily_log_closed BEFORE UPDATE OR DELETE ON daily_logs FOR EACH ROW EXECUTE FUNCTION protect_closed_log();

CREATE FUNCTION protect_closed_log_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Espera a quien esté cerrando la bitácora y después lee su estado final.
  PERFORM 1 FROM daily_logs WHERE id IN (NEW.daily_log_id, OLD.daily_log_id) ORDER BY id FOR SHARE;
  IF EXISTS (SELECT 1 FROM daily_logs WHERE id IN (NEW.daily_log_id, OLD.daily_log_id) AND status = 'closed') THEN
    RAISE EXCEPTION 'DAILY_LOG_CLOSED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER daily_log_entry_closed BEFORE INSERT OR UPDATE OR DELETE ON daily_log_entries FOR EACH ROW EXECUTE FUNCTION protect_closed_log_entry();

CALL maintenance.apply_common_rules();
