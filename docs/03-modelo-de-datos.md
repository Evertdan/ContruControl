# 03. Modelo de datos

Esquema de referencia en PostgreSQL 16. Reemplaza a los fragmentos `sqliteTable` de los módulos. PostgreSQL es una decisión tomada: el proyecto inicia desde cero y no hay datos que migrar ([decisión 0001](decisiones/0001-correcciones-previas-al-desarrollo.md)).

## Convenciones

| Tema | Regla |
| --- | --- |
| Identificador | `uuid` creado en el cliente. Es también la clave de idempotencia al sincronizar |
| Empresa | Toda tabla de negocio tiene `organization_id`. Las llaves foráneas lo incluyen, para que un registro no pueda apuntar a otra empresa |
| Cantidades de ley | `labor_rules` y `labor_trade_minimums` son iguales para todas las empresas. La app solo las lee; se cambian con una migración. Un año sin sueldos publicados usa los últimos conocidos |
| Dinero | `bigint` en centavos, con sufijo `_cents`, sin excepción |
| Cantidad | `numeric(14,4)` |
| Porcentaje | `numeric(9,6)` como fracción: 25 % es `0.25` |
| Día de obra | `date`. Nunca se convierte de zona horaria |
| Instante | `timestamptz` en UTC |
| Estado | Código en inglés en la base; etiqueta en español en la interfaz |
| Versión | `version` aumenta en cada cambio y detecta ediciones simultáneas |
| Usuario | `text` con el identificador de `auth_users` |

`_base` aporta a cada tabla: `id`, `organization_id`, `created_by`, `created_at`, `updated_at` y `version`.

## Relaciones principales

```mermaid
erDiagram
  organizations ||--o{ team_members : tiene
  organizations ||--o{ clients : tiene
  clients ||--o{ quotes : recibe
  quotes ||--o{ quote_items : contiene
  quotes |o--o| projects : origina
  clients ||--o{ projects : contrata
  projects ||--o{ project_members : asigna
  projects ||--o{ budget_categories : agrupa
  budget_categories ||--o{ budget_items : presupuesta
  budget_categories |o--o{ cost_entries : acumula
  projects ||--o{ transactions : mueve
  projects ||--o{ cost_entries : acumula
  projects ||--o{ daily_logs : documenta
  projects ||--o{ attendance : registra
  employees ||--o{ attendance : asiste
  employees ||--o{ employee_wages : gana
  attendance }o--o| payroll_items : paga
  projects ||--o{ estimates : estima
  budget_items ||--o{ estimate_items : avanza
  estimates |o--o| receivables : genera
  suppliers ||--o{ purchase_orders : surte
  purchase_orders ||--o{ receptions : recibe
  receptions |o--o| payables : genera
  materials ||--o{ stock_movements : mueve
```

## Tres conceptos de dinero que no deben mezclarse

| Tabla | Responde | Ejemplo |
| --- | --- | --- |
| `transactions` | ¿Cuánto dinero entró o salió? | Pagar al proveedor |
| `cost_entries` | ¿Cuánto ha costado la obra? | Recibir cemento en la obra, aunque no se haya pagado |
| `receivables` y `payables` | ¿Quién debe a quién? | Estimación aprobada sin cobrar |

| Hecho | `transactions` | `cost_entries` | Cuenta |
| --- | --- | --- | --- |
| Gasto directo aprobado | Salida | Sí | No |
| Recepción de material en obra | No | Sí | `payables` |
| Recepción de material en bodega | No | No | `payables` |
| Traslado de bodega a obra | No | Sí, al último costo; con su IVA si la obra es exenta | No |
| Regreso de obra a bodega | No | Sí, en negativo | No |
| Existencia inicial en obra | No | Solo si aún no estaba en sus gastos | No |
| Consumo dentro de la obra | No | No, ya se cargó al entrar | No |
| Pago a proveedor | Salida | Solo el IVA que no se recupera, si la cuenta es de una obra General | Reduce `payables` |
| Adelanto a trabajador | Salida | No | Saldo del trabajador |
| Cierre de prenómina | No | Sí, importe bruto por obra y partida | No |
| Pago de prenómina | Salida, importe neto | No | No |
| Uso de equipo propio | No | Sí, horas × costo base | No |
| Uso de equipo rentado | No | No, lo carga el gasto de la renta | No |
| Combustible o reparación de equipo | Salida, como gasto | Sí, a través de ese gasto | No |
| Anticipo del cliente cobrado | Entrada | No | Reduce `receivables` |
| Estimación aprobada | No | No | `receivables` |
| Cobro de estimación | Entrada | No | Reduce `receivables` |

## DDL

El bloque completo se ejecuta sobre una base vacía.

```sql
CREATE TABLE organizations (
  id uuid PRIMARY KEY,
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
  auto_approve_limit_cents bigint NOT NULL DEFAULT 200000 CHECK (auto_approve_limit_cents >= 0),
  manager_approve_limit_cents bigint NOT NULL DEFAULT 2000000 CHECK (manager_approve_limit_cents >= 0),
  progress_gap_alert numeric(9,6) NOT NULL DEFAULT 0.10,
  quote_validity_days integer NOT NULL DEFAULT 30 CHECK (quote_validity_days > 0),
  monday_hours numeric(4,2) NOT NULL DEFAULT 8 CHECK (monday_hours BETWEEN 0 AND 24),
  tuesday_hours numeric(4,2) NOT NULL DEFAULT 8 CHECK (tuesday_hours BETWEEN 0 AND 24),
  wednesday_hours numeric(4,2) NOT NULL DEFAULT 8 CHECK (wednesday_hours BETWEEN 0 AND 24),
  thursday_hours numeric(4,2) NOT NULL DEFAULT 8 CHECK (thursday_hours BETWEEN 0 AND 24),
  friday_hours numeric(4,2) NOT NULL DEFAULT 8 CHECK (friday_hours BETWEEN 0 AND 24),
  saturday_hours numeric(4,2) NOT NULL DEFAULT 6 CHECK (saturday_hours BETWEEN 0 AND 24),
  sunday_hours numeric(4,2) NOT NULL DEFAULT 0 CHECK (sunday_hours BETWEEN 0 AND 24),
  -- NULL: la empresa no ha contestado.
  wage_includes_rest boolean,
  wage_zone text NOT NULL DEFAULT 'general' CHECK (wage_zone IN ('general','border')),
  closure_requested_at timestamptz,
  -- Sin esto no se borra: la constancia dice quién lo pidió.
  closure_requested_by text,
  -- Desde aquí ya no se puede cancelar: sus archivos pueden faltar.
  erasure_started_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (auto_approve_limit_cents >= 0 AND manager_approve_limit_cents >= auto_approve_limit_cents),
  CONSTRAINT erasure_needs_closure CHECK (erasure_started_at IS NULL OR (closure_requested_at IS NOT NULL AND closure_requested_by IS NOT NULL))
);

-- Acceso propio con Better Auth. Una persona no pertenece a una empresa: sin protección por filas.
CREATE TABLE auth_users (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  email_verified boolean NOT NULL DEFAULT false,
  image text,
  phone text NOT NULL,
  terms_version text NOT NULL,
  terms_accepted_at timestamptz NOT NULL,
  terms_ip text, -- NULL: aceptó antes de guardar la dirección.
  terms_hash text, -- SHA-256 del texto que se mostró, con sus datos. NULL: aceptó antes de guardarlo.
  accepts_promotions boolean NOT NULL DEFAULT false,
  two_factor_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth_sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  active_organization_id uuid REFERENCES organizations ON DELETE SET NULL,
  ip_address text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);
CREATE INDEX auth_sessions_organization_idx ON auth_sessions (active_organization_id);
CREATE TABLE auth_accounts (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  password text,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id)
);
CREATE INDEX auth_accounts_user_idx ON auth_accounts (user_id);
CREATE TABLE auth_verifications (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_verifications_identifier_idx ON auth_verifications (identifier);
-- Verificación en dos pasos. `secret` y `recovery_codes` se guardan cifrados con BETTER_AUTH_SECRET; `last_step` impide usar un código dos veces.
CREATE TABLE auth_two_factors (
  id text PRIMARY KEY,
  user_id text NOT NULL UNIQUE REFERENCES auth_users ON DELETE CASCADE,
  secret text NOT NULL,
  recovery_codes text NOT NULL,
  verified boolean NOT NULL DEFAULT false,
  failed_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_step bigint
);
-- Solicitudes a soporte para quitar los dos pasos. Con `two_factor_id`, una solicitud no alcanza a los que la persona active después.
CREATE TABLE auth_two_step_removals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES auth_users ON DELETE CASCADE,
  two_factor_id text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  applied_at timestamptz CHECK (applied_at >= requested_at + interval '72 hours'),
  told_at timestamptz,
  CHECK (cancelled_at IS NULL OR applied_at IS NULL)
);
CREATE UNIQUE INDEX auth_two_step_removals_open_idx ON auth_two_step_removals (two_factor_id) WHERE cancelled_at IS NULL;

-- Preferencias personales: no pertenecen a una empresa.
CREATE TABLE user_settings (
  user_id text PRIMARY KEY,
  name text NOT NULL,
  phone text,
  photo_jpeg bytea CHECK (octet_length(photo_jpeg) <= 100000),
  signature_png bytea,
  language text NOT NULL DEFAULT 'es' CHECK (language IN ('es','en')),
  timezone text NOT NULL DEFAULT 'America/Mexico_City',
  theme text NOT NULL DEFAULT 'light' CHECK (theme IN ('light','dark','auto')),
  push_notifications boolean NOT NULL DEFAULT true,
  email_notifications boolean NOT NULL DEFAULT true,
  notification_types jsonb NOT NULL DEFAULT '["receivables","approvals","projects","stock","attendance","equipment"]',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Un registro por navegador que aceptó avisos. Es de la persona, no de una empresa, y se borra al cerrar su sesión.
CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY,
  user_id text NOT NULL,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  session_id text REFERENCES auth_sessions ON DELETE CASCADE
);
CREATE INDEX push_subscriptions_session_idx ON push_subscriptions (session_id);

-- Evita procesar dos veces el mismo aviso del proveedor de cobros.
CREATE TABLE webhook_events (
  provider text NOT NULL CHECK (provider IN ('billing')),
  event_id text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  PRIMARY KEY (provider, event_id)
);

-- Plantilla de columnas comunes. Se elimina al final.
CREATE TABLE _base (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  UNIQUE (organization_id, id)
);

---------------------------------------------------------------- Plataforma
CREATE TABLE team_members (LIKE _base INCLUDING ALL,
  user_id text,
  email text NOT NULL,
  name text,
  role text NOT NULL CHECK (role IN ('admin','manager','resident','accountant')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','revoked')),
  invited_at timestamptz NOT NULL DEFAULT now(),
  accepted_at timestamptz,
  revoked_at timestamptz,
  last_access_at timestamptz,
  invitation_hash text UNIQUE,
  invitation_expires_at timestamptz,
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

CREATE TABLE files (LIKE _base INCLUDING ALL,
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
CREATE TABLE file_links (LIKE _base INCLUDING ALL,
  file_id uuid NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  position integer NOT NULL DEFAULT 0,
  -- Qué muestra una foto.
  description text,
  place text,
  budget_category_id uuid,
  UNIQUE (file_id, entity_type, entity_id),
  FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id)
);

CREATE TABLE audit_log (LIKE _base INCLUDING ALL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  project_id uuid,
  summary text NOT NULL,
  changes jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE notifications (LIKE _base INCLUDING ALL,
  user_id text NOT NULL,
  type text NOT NULL CHECK (type IN ('receivables','approvals','projects','stock','attendance','equipment','account')),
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

CREATE TABLE subscriptions (LIKE _base INCLUDING ALL,
  plan text NOT NULL CHECK (plan IN ('trial','independent','builder','company')),
  status text NOT NULL CHECK (status IN ('trialing','active','past_due','read_only','cancelled')),
  provider_customer_id text UNIQUE,
  provider_subscription_id text UNIQUE,
  trial_ends_at timestamptz,
  current_period_ends_at timestamptz,
  grace_ends_at timestamptz,
  provider_checkout_id text,
  provider_checkout_url text,
  checkout_consent_id uuid, -- el permiso que abrió esa página, o que la está abriendo
  provider_turn bigint NOT NULL DEFAULT 0,
  hired_total_cents bigint CHECK (hired_total_cents > 0), -- lo que cobra cada mes el plan contratado, con IVA; lo dice el proveedor
  UNIQUE (organization_id)
);

-- Reloj de las consultas al proveedor de cobros. `provider_turn` es cuándo se guardó la última: si alguien guardó algo después de que
-- otra consulta empezó, esa consulta se repite. Así, lo guardado siempre se leyó después que todo lo guardado antes.
CREATE SEQUENCE billing_turns;

-- El permiso para cobrar cada mes, como lo leyó quien lo dio. No cambia.
CREATE TABLE subscription_consents (LIKE _base INCLUDING ALL,
  plan text NOT NULL CHECK (plan IN ('independent','builder','company')),
  subtotal_cents bigint NOT NULL CHECK (subtotal_cents > 0),
  tax_cents bigint NOT NULL CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents > 0 AND total_cents = subtotal_cents + tax_cents),
  frequency text NOT NULL CHECK (frequency IN ('month')),
  first_charge_at timestamptz, -- nulo: se cobra al contratar
  accepted_text text NOT NULL,
  ip_address text NOT NULL
);

-- Un renglón por cobro confirmado por el proveedor. No cambia.
CREATE TABLE subscription_payments (LIKE _base INCLUDING ALL,
  provider_invoice_id text NOT NULL UNIQUE,
  subtotal_cents bigint NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents bigint NOT NULL CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents > 0 AND total_cents = subtotal_cents + tax_cents),
  paid_at timestamptz NOT NULL,
  period_starts_at timestamptz NOT NULL,
  period_ends_at timestamptz NOT NULL
);
CREATE INDEX subscription_payments_by_date ON subscription_payments (organization_id, paid_at DESC);

-- Lo que conservamos 10 años de una empresa que se borró: el permiso para cobrar, como lo leyó, y sus cobros. Solo lo escribe
-- el borrado, del dueño de las tablas. Sin una regla que lo permita, la app no lo lee ni lo cambia.
-- No lleva `organization_id`: las tablas con esa columna se borran con la empresa.
CREATE TABLE kept_billing (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL,
  company_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('consent','payment','customer')),
  record jsonb NOT NULL,
  kept_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE kept_billing ENABLE ROW LEVEL SECURITY;

---------------------------------------------------------------- Comercial
CREATE TABLE clients (LIKE _base INCLUDING ALL,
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

CREATE TABLE concepts (LIKE _base INCLUDING ALL,
  name text NOT NULL,
  category text NOT NULL,
  unit text NOT NULL,
  cost_cents bigint NOT NULL CHECK (cost_cents >= 0),
  archived_at timestamptz
);

CREATE TABLE quote_templates (LIKE _base INCLUDING ALL,
  name text NOT NULL,
  description text,
  archived_at timestamptz
);

-- cantidad = fixed_quantity + per_m2 * m2 + per_level * niveles
CREATE TABLE quote_template_items (LIKE _base INCLUDING ALL,
  template_id uuid NOT NULL,
  concept_id uuid NOT NULL,
  fixed_quantity numeric(14,4) NOT NULL DEFAULT 0,
  per_m2 numeric(14,6) NOT NULL DEFAULT 0,
  per_level numeric(14,6) NOT NULL DEFAULT 0,
  position integer NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, template_id) REFERENCES quote_templates(organization_id, id),
  FOREIGN KEY (organization_id, concept_id) REFERENCES concepts(organization_id, id)
);

CREATE TABLE quotes (LIKE _base INCLUDING ALL,
  folio text,
  client_id uuid,
  project_name text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','rejected','expired','cancelled')),
  location text,
  surface_m2 numeric(14,4),
  levels integer,
  validity_days integer NOT NULL DEFAULT 30 CHECK (validity_days > 0),
  payment_terms text,
  advance_rate numeric(9,6) NOT NULL DEFAULT 0 CHECK (advance_rate BETWEEN 0 AND 1),
  markup_rate numeric(9,6) NOT NULL DEFAULT 0.25 CHECK (markup_rate >= 0),
  cost_cents bigint NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
  items_cents bigint NOT NULL DEFAULT 0 CHECK (items_cents >= 0),
  rounding_cents bigint NOT NULL DEFAULT 0,
  -- Precio fijado desde el simulador. NULL: el subtotal es la suma de renglones.
  target_subtotal_cents bigint CHECK (target_subtotal_cents > 0),
  subtotal_cents bigint NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  -- Exenta no es 0 %: es un tipo aparte. El IVA de sus materiales es costo y nunca llega al cliente.
  tax_kind text NOT NULL DEFAULT 'general' CHECK (tax_kind IN ('general','exempt')),
  material_share numeric(9,6) CHECK (material_share BETWEEN 0 AND 1),
  material_tax_rate numeric(9,6) CHECK (material_tax_rate >= 0),
  tax_rate numeric(9,6) NOT NULL,
  tax_cents bigint NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  notes text,
  sent_at timestamptz,
  expires_on date,
  decided_at timestamptz,
  decision_source text CHECK (decision_source IN ('client_link','manual')),
  decision_reason text,
  UNIQUE (organization_id, folio),
  CHECK (subtotal_cents = items_cents + rounding_cents),
  CHECK (total_cents = subtotal_cents + tax_cents),
  CHECK (tax_kind = 'general' OR tax_rate = 0),
  CHECK (num_nonnulls(material_share, material_tax_rate) = CASE tax_kind WHEN 'exempt' THEN 2 ELSE 0 END),
  CHECK (target_subtotal_cents IS NULL OR subtotal_cents = target_subtotal_cents),
  CHECK (status IN ('draft','cancelled') OR (folio IS NOT NULL AND client_id IS NOT NULL)),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id)
);

CREATE TABLE quote_items (LIKE _base INCLUDING ALL,
  quote_id uuid NOT NULL,
  concept_id uuid,
  name text NOT NULL,
  category text,
  unit text NOT NULL,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  quantity_is_manual boolean NOT NULL DEFAULT false,
  unit_cost_cents bigint NOT NULL CHECK (unit_cost_cents >= 0),
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents >= 0),
  position integer NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, quote_id) REFERENCES quotes(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, concept_id) REFERENCES concepts(organization_id, id)
);

-- Solo se guarda el hash del token; el token completo aparece una vez.
CREATE TABLE quote_share_links (LIKE _base INCLUDING ALL,
  quote_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  first_viewed_at timestamptz,
  FOREIGN KEY (organization_id, quote_id) REFERENCES quotes(organization_id, id)
);

---------------------------------------------------------------- Obra
CREATE TABLE projects (LIKE _base INCLUDING ALL,
  client_id uuid NOT NULL,
  quote_id uuid UNIQUE,
  name text NOT NULL CHECK (length(name) >= 3),
  description text CHECK (length(description) <= 500),
  location text NOT NULL,
  contract_cents bigint NOT NULL CHECK (contract_cents > 0),
  -- Ajuste por redondeo heredado de la cotización; se cobra en la última estimación.
  rounding_cents bigint NOT NULL DEFAULT 0,
  -- El de su cotización. Una obra exenta guarda la tasa en cero.
  tax_kind text NOT NULL DEFAULT 'general' CHECK (tax_kind IN ('general','exempt')),
  tax_rate numeric(9,6) NOT NULL,
  advance_rate numeric(9,6) NOT NULL DEFAULT 0 CHECK (advance_rate BETWEEN 0 AND 1),
  start_date date NOT NULL,
  execution_days integer NOT NULL CHECK (execution_days BETWEEN 1 AND 730),
  payment_terms text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','completed','cancelled')),
  status_reason text,
  -- Un gasto o una captura sin red anterior a este momento se acepta aunque la obra esté detenida.
  status_changed_at timestamptz,
  CHECK (tax_kind = 'general' OR tax_rate = 0),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, quote_id) REFERENCES quotes(organization_id, id)
);

CREATE TABLE project_members (LIKE _base INCLUDING ALL,
  project_id uuid NOT NULL,
  team_member_id uuid NOT NULL,
  removed_at timestamptz,
  UNIQUE (project_id, team_member_id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  FOREIGN KEY (organization_id, team_member_id) REFERENCES team_members(organization_id, id)
);

-- Partida: grupo de conceptos. Todo costo de la obra se compara a este nivel.
CREATE TABLE budget_categories (LIKE _base INCLUDING ALL,
  project_id uuid NOT NULL,
  name text NOT NULL,
  -- Aumento o reducción del costo presupuestado, con motivo en audit_log.
  adjustment_cents bigint NOT NULL DEFAULT 0,
  position integer NOT NULL DEFAULT 0,
  UNIQUE (project_id, name),
  UNIQUE (organization_id, project_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);
-- La partida que muestra una foto.
ALTER TABLE file_links ADD FOREIGN KEY (organization_id, budget_category_id) REFERENCES budget_categories(organization_id, id);

CREATE TABLE budget_items (LIKE _base INCLUDING ALL,
  project_id uuid NOT NULL,
  budget_category_id uuid NOT NULL,
  name text NOT NULL,
  unit text NOT NULL,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_cost_cents bigint NOT NULL CHECK (unit_cost_cents >= 0),
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0),
  total_cost_cents bigint NOT NULL CHECK (total_cost_cents >= 0),
  total_price_cents bigint NOT NULL CHECK (total_price_cents >= 0),
  position integer NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  FOREIGN KEY (organization_id, project_id, budget_category_id) REFERENCES budget_categories(organization_id, project_id, id)
);

CREATE TABLE daily_logs (LIKE _base INCLUDING ALL,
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
CREATE TABLE daily_log_entries (LIKE _base INCLUDING ALL,
  daily_log_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('activity','material','incident','decision','person')),
  description text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  position integer NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, daily_log_id) REFERENCES daily_logs(organization_id, id)
);

CREATE TABLE daily_log_notes (LIKE _base INCLUDING ALL,
  daily_log_id uuid NOT NULL,
  body text NOT NULL,
  FOREIGN KEY (organization_id, daily_log_id) REFERENCES daily_logs(organization_id, id)
);

CREATE TABLE estimates (LIKE _base INCLUDING ALL,
  project_id uuid NOT NULL,
  folio text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','approved','rejected','paid','cancelled')),
  issue_date date NOT NULL,
  due_date date NOT NULL,
  rounding_cents bigint NOT NULL DEFAULT 0,
  subtotal_cents bigint NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  amortization_rate numeric(9,6) NOT NULL DEFAULT 0 CHECK (amortization_rate BETWEEN 0 AND 1),
  amortization_cents bigint NOT NULL DEFAULT 0 CHECK (amortization_cents >= 0),
  tax_rate numeric(9,6) NOT NULL,
  tax_cents bigint NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  content_hash text,
  -- Lo que se firmó, completo: un cambio en el cliente o la empresa no lo altera.
  signed_content jsonb,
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

CREATE INDEX estimates_signed_pdf ON estimates (organization_id, signed_pdf_file_id) WHERE signed_pdf_file_id IS NOT NULL;

CREATE TABLE estimate_items (LIKE _base INCLUDING ALL,
  estimate_id uuid NOT NULL,
  budget_item_id uuid NOT NULL,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents >= 0),
  UNIQUE (estimate_id, budget_item_id),
  FOREIGN KEY (organization_id, estimate_id) REFERENCES estimates(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, budget_item_id) REFERENCES budget_items(organization_id, id)
);

CREATE TABLE estimate_signatures (LIKE _base INCLUDING ALL,
  estimate_id uuid NOT NULL,
  party text NOT NULL CHECK (party IN ('client','contractor')),
  signer_name text NOT NULL,
  signature_file_id uuid NOT NULL UNIQUE,
  content_hash text NOT NULL,
  signed_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  FOREIGN KEY (organization_id, estimate_id) REFERENCES estimates(organization_id, id),
  FOREIGN KEY (organization_id, signature_file_id) REFERENCES files(organization_id, id)
);
CREATE UNIQUE INDEX estimate_signatures_active ON estimate_signatures (estimate_id, party) WHERE voided_at IS NULL;

---------------------------------------------------------------- Finanzas
CREATE TABLE transactions (LIKE _base INCLUDING ALL,
  folio text,
  project_id uuid,
  budget_category_id uuid,
  supplier_id uuid,
  replaces_id uuid UNIQUE,
  type text NOT NULL CHECK (type IN ('income','expense')),
  category text NOT NULL,
  description text NOT NULL CHECK (length(description) >= 3),
  occurred_on date NOT NULL,
  subtotal_cents bigint NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents bigint NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents > 0),
  payment_method text NOT NULL CHECK (payment_method IN ('cash','transfer','debit_card','credit_card','check')),
  has_invoice boolean NOT NULL DEFAULT false,
  source_type text NOT NULL DEFAULT 'direct' CHECK (source_type IN ('direct','receivable_payment','payable_payment','payroll','salary_advance','equipment_event')),
  source_id uuid,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  -- Se decide al guardar: cambiar los límites no reevalúa los gastos anteriores.
  required_approver text CHECK (required_approver IN ('manager','admin')),
  decided_by text,
  decided_at timestamptz,
  decision_reason text,
  UNIQUE (organization_id, folio),
  UNIQUE (source_type, source_id),
  CHECK (total_cents = subtotal_cents + tax_cents),
  CHECK (status NOT IN ('rejected','cancelled') OR decision_reason IS NOT NULL),
  CHECK ((source_type = 'direct') = (source_id IS NULL)),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  CHECK (budget_category_id IS NULL OR project_id IS NOT NULL),
  CHECK (has_invoice OR tax_cents = 0 OR source_type <> 'direct' OR type = 'income'),
  FOREIGN KEY (organization_id, replaces_id) REFERENCES transactions(organization_id, id),
  FOREIGN KEY (organization_id, project_id, budget_category_id) REFERENCES budget_categories(organization_id, project_id, id)
);
CREATE INDEX file_links_entity ON file_links (organization_id, entity_type, entity_id);
CREATE INDEX transactions_by_date ON transactions (organization_id, occurred_on DESC);
CREATE INDEX transactions_by_project ON transactions (project_id, status);
CREATE INDEX transactions_by_author ON transactions (organization_id, created_by, occurred_on);

CREATE TABLE cost_entries (LIKE _base INCLUDING ALL,
  project_id uuid NOT NULL,
  budget_category_id uuid,
  category text NOT NULL,
  occurred_on date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0),
  source_type text NOT NULL CHECK (source_type IN ('transaction','reception_item','stock_movement','payroll_item','equipment_event','reversal')),
  source_id uuid NOT NULL,
  UNIQUE NULLS NOT DISTINCT (source_type, source_id, project_id, budget_category_id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  FOREIGN KEY (organization_id, project_id, budget_category_id) REFERENCES budget_categories(organization_id, project_id, id)
);

CREATE TABLE receivables (LIKE _base INCLUDING ALL,
  client_id uuid,
  debtor_name text NOT NULL,
  project_id uuid,
  source_type text NOT NULL CHECK (source_type IN ('advance','estimate','asset_rental','other')),
  source_id uuid,
  description text NOT NULL,
  due_date date NOT NULL,
  subtotal_cents bigint NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents bigint NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents > 0),
  paid_cents bigint NOT NULL DEFAULT 0, -- lo recibido más lo retenido
  withheld_cents bigint NOT NULL DEFAULT 0, -- la parte de paid_cents que es ISR retenido
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','partial','paid','cancelled')),
  UNIQUE (source_type, source_id),
  -- Un anticipo no lleva source_id: una obra puede tener varios.
  CHECK (source_type <> 'advance' OR (project_id IS NOT NULL AND source_id IS NULL)),
  CHECK (source_type <> 'estimate' OR source_id IS NOT NULL),
  CHECK (paid_cents BETWEEN 0 AND total_cents),
  CHECK (withheld_cents BETWEEN 0 AND paid_cents),
  CHECK (total_cents = subtotal_cents + tax_cents),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

CREATE TABLE receivable_payments (LIKE _base INCLUDING ALL,
  receivable_id uuid NOT NULL,
  paid_on date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0), -- lo recibido
  withheld_cents bigint NOT NULL DEFAULT 0 CHECK (withheld_cents >= 0),
  subtotal_cents bigint NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents bigint NOT NULL CHECK (tax_cents >= 0),
  payment_method text NOT NULL,
  cancelled_at timestamptz,
  cancel_reason text,
  CHECK (amount_cents = subtotal_cents + tax_cents),
  CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL)),
  FOREIGN KEY (organization_id, receivable_id) REFERENCES receivables(organization_id, id)
);

---------------------------------------------------------------- Personal
-- Lo que la ley cambia cada año, igual para todas las empresas: sin empresa ni protección por filas (CC-807).
CREATE TABLE labor_rules (
  starts_on date PRIMARY KEY,
  week_hours integer NOT NULL CHECK (week_hours BETWEEN 1 AND 168),
  double_hours integer NOT NULL CHECK (double_hours >= 0),
  triple_hours integer NOT NULL CHECK (triple_hours >= 0),
  -- NULL: los sueldos de ese año no se han publicado; rigen los últimos conocidos.
  general_minimum_cents bigint CHECK (general_minimum_cents > 0),
  border_minimum_cents bigint CHECK (border_minimum_cents > 0),
  CHECK ((general_minimum_cents IS NULL) = (border_minimum_cents IS NULL))
);
-- El mínimo de cada oficio, en el año en que se publicó junto con los generales.
CREATE TABLE labor_trade_minimums (
  starts_on date NOT NULL REFERENCES labor_rules,
  trade text NOT NULL CHECK (trade ~ '\S'),
  minimum_cents bigint NOT NULL CHECK (minimum_cents > 0),
  PRIMARY KEY (starts_on, trade)
);
-- La app solo las lee: se cambian con una migración.
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'cc_app') THEN
    REVOKE ALL ON labor_rules, labor_trade_minimums FROM cc_app;
    GRANT SELECT ON labor_rules, labor_trade_minimums TO cc_app;
  END IF;
END $$;

CREATE TABLE employees (LIKE _base INCLUDING ALL,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'site' CHECK (kind IN ('site','office')),
  category text NOT NULL,
  daily_wage_cents bigint NOT NULL CHECK (daily_wage_cents > 0),
  work_hours numeric(4,2) NOT NULL DEFAULT 8,
  lunch_hours numeric(4,2) NOT NULL DEFAULT 1,
  -- Solo cuenta para listas de antes de 2027. Desde entonces a todos se les pagan horas extra (CC-807).
  pays_overtime boolean NOT NULL DEFAULT false,
  overtime_rate_cents bigint CHECK (overtime_rate_cents >= 0),
  phone text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','resting','unavailable','terminated')),
  -- NULL: como diga la empresa.
  wage_includes_rest boolean,
  -- Clave de labor_trade_minimums.trade.
  trade text CHECK (trade ~ '\S'),
  -- Último día trabajado; solo lo lleva quien causó baja.
  terminated_on date,
  CHECK ((status = 'terminated') = (terminated_on IS NOT NULL)),
  CHECK (NOT pays_overtime OR coalesce(overtime_rate_cents, 0) > 0)
);

-- El sueldo de cada trabajador desde cada día. El vigente también está en employees (CC-807).
CREATE TABLE employee_wages (LIKE _base INCLUDING ALL,
  employee_id uuid NOT NULL,
  -- El primero empieza el 2000-01-01, antes que cualquier lista.
  starts_on date NOT NULL,
  daily_wage_cents bigint NOT NULL CHECK (daily_wage_cents > 0),
  -- NULL: ese sueldo no pagaba horas extra.
  overtime_rate_cents bigint CHECK (overtime_rate_cents > 0),
  UNIQUE (employee_id, starts_on),
  FOREIGN KEY (organization_id, employee_id) REFERENCES employees(organization_id, id)
);

CREATE TABLE employee_projects (LIKE _base INCLUDING ALL,
  employee_id uuid NOT NULL,
  project_id uuid NOT NULL,
  removed_at timestamptz,
  FOREIGN KEY (organization_id, employee_id) REFERENCES employees(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);
-- Cada estancia es un registro.
CREATE UNIQUE INDEX employee_projects_one_stay ON employee_projects (employee_id, project_id) WHERE removed_at IS NULL;

CREATE TABLE payroll_periods (LIKE _base INCLUDING ALL,
  -- NULL: el periodo abarca todas las obras.
  project_id uuid,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','closed','paid','cancelled')),
  closed_at timestamptz,
  CHECK (ends_on >= starts_on),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

CREATE TABLE payroll_items (LIKE _base INCLUDING ALL,
  period_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  full_days integer NOT NULL,
  half_days integer NOT NULL,
  overtime_hours numeric(6,2) NOT NULL,
  gross_cents bigint NOT NULL CHECK (gross_cents >= 0),
  deductions_cents bigint NOT NULL DEFAULT 0 CHECK (deductions_cents >= 0),
  net_cents bigint NOT NULL,
  signature_file_id uuid,
  signed_at timestamptz,
  paid_at timestamptz,
  UNIQUE (period_id, employee_id),
  UNIQUE (signature_file_id),
  CHECK (net_cents >= 0 AND net_cents = gross_cents - deductions_cents),
  FOREIGN KEY (organization_id, period_id) REFERENCES payroll_periods(organization_id, id),
  FOREIGN KEY (organization_id, employee_id) REFERENCES employees(organization_id, id),
  FOREIGN KEY (organization_id, signature_file_id) REFERENCES files(organization_id, id)
);

-- Los renglones de un recibo, como se calcularon al cerrar: no cambian aunque cambien las reglas. Los recibos cerrados antes no tienen (CC-807).
CREATE TABLE payroll_item_lines (LIKE _base INCLUDING ALL,
  payroll_item_id uuid NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  -- full, half y overtime; con las reglas de la ley, también holiday, holiday_worked, rest, overtime_double, overtime_triple y overtime_difference. Sin lista cerrada.
  kind text NOT NULL CHECK (kind ~ '\S'),
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  rate_cents bigint NOT NULL CHECK (rate_cents >= 0),
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
  -- Una diferencia dice qué día corrige y si es de otra obra que la del periodo, sin decir cuál.
  work_date date,
  is_other_project boolean NOT NULL DEFAULT false,
  UNIQUE (payroll_item_id, position),
  FOREIGN KEY (organization_id, payroll_item_id) REFERENCES payroll_items(organization_id, id)
);

-- Al pasar lista se copia el sueldo que regía ese día: cambiarlo después no altera el pasado.
CREATE TABLE attendance (LIKE _base INCLUDING ALL,
  employee_id uuid NOT NULL,
  project_id uuid NOT NULL,
  budget_category_id uuid,
  work_date date NOT NULL,
  day_fraction numeric(2,1) NOT NULL CHECK (day_fraction IN (0, 0.5, 1)),
  entry_time time,
  exit_time time,
  overtime_hours numeric(4,2) NOT NULL DEFAULT 0 CHECK (overtime_hours BETWEEN 0 AND 16),
  daily_wage_cents bigint NOT NULL CHECK (daily_wage_cents >= 0),
  overtime_rate_cents bigint NOT NULL DEFAULT 0 CHECK (overtime_rate_cents >= 0),
  payroll_item_id uuid,
  -- Sin trabajar se paga el día; trabajado, el día más el doble. Cuenta en todas las obras de esa persona ese día (CC-807).
  is_holiday boolean NOT NULL DEFAULT false,
  UNIQUE (employee_id, project_id, work_date),
  CONSTRAINT attendance_holiday_by_law CHECK (NOT is_holiday OR work_date >= '2027-01-01'),
  FOREIGN KEY (organization_id, employee_id) REFERENCES employees(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  FOREIGN KEY (organization_id, payroll_item_id) REFERENCES payroll_items(organization_id, id),
  FOREIGN KEY (organization_id, project_id, budget_category_id) REFERENCES budget_categories(organization_id, project_id, id)
);

CREATE FUNCTION check_attendance_day() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM employees WHERE id = NEW.employee_id FOR UPDATE;
  IF (SELECT coalesce(sum(day_fraction), 0) FROM attendance
      WHERE employee_id = NEW.employee_id AND work_date = NEW.work_date AND id <> NEW.id) + NEW.day_fraction > 1 THEN
    RAISE EXCEPTION 'ATTENDANCE_EXCEEDS_DAY' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER attendance_day BEFORE INSERT OR UPDATE ON attendance FOR EACH ROW EXECUTE FUNCTION check_attendance_day();

-- Lo que un recibo pagó por cada día con las reglas de la ley. Así, una lista tardía que sube al triple horas ya pagadas al doble
-- deja una diferencia, que se paga una vez. Los días pagados antes no tienen y nunca dejan diferencia (CC-807).
CREATE TABLE payroll_item_days (LIKE _base INCLUDING ALL,
  payroll_item_id uuid NOT NULL,
  attendance_id uuid NOT NULL,
  -- En un día que ya había pagado otro recibo, un festivo que se quedó sin pagar.
  day_cents bigint NOT NULL CHECK (day_cents >= 0),
  rest_cents bigint NOT NULL CHECK (rest_cents >= 0),
  double_cents bigint NOT NULL CHECK (double_cents >= 0),
  triple_cents bigint NOT NULL CHECK (triple_cents >= 0),
  -- De horas extra y festivos trabajados de un día que ya había pagado otro recibo.
  difference_cents bigint NOT NULL CHECK (difference_cents >= 0),
  -- El doble de lo trabajado en un festivo.
  holiday_cents bigint NOT NULL DEFAULT 0 CHECK (holiday_cents >= 0),
  UNIQUE (payroll_item_id, attendance_id),
  FOREIGN KEY (organization_id, payroll_item_id) REFERENCES payroll_items(organization_id, id),
  FOREIGN KEY (organization_id, attendance_id) REFERENCES attendance(organization_id, id)
);
CREATE INDEX payroll_item_days_of_attendance ON payroll_item_days (attendance_id);

CREATE TABLE salary_advances (LIKE _base INCLUDING ALL,
  employee_id uuid NOT NULL,
  given_on date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  recovered_cents bigint NOT NULL DEFAULT 0,
  notes text,
  cancelled_at timestamptz,
  -- La parte que pasa de lo ganado al entregarlo; no cambia. NULL: registrado antes de 2027, se descuenta completo.
  loan_cents bigint CHECK (loan_cents BETWEEN 0 AND amount_cents),
  CHECK (recovered_cents BETWEEN 0 AND amount_cents),
  FOREIGN KEY (organization_id, employee_id) REFERENCES employees(organization_id, id)
);

CREATE TABLE salary_advance_deductions (LIKE _base INCLUDING ALL,
  advance_id uuid NOT NULL,
  payroll_item_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  UNIQUE (advance_id, payroll_item_id),
  FOREIGN KEY (organization_id, advance_id) REFERENCES salary_advances(organization_id, id),
  FOREIGN KEY (organization_id, payroll_item_id) REFERENCES payroll_items(organization_id, id)
);

---------------------------------------------------------------- Suministro
-- Material maestro: permite comparar el mismo producto entre proveedores.
CREATE TABLE materials (LIKE _base INCLUDING ALL,
  name text NOT NULL,
  unit text NOT NULL,
  category text,
  last_cost_cents bigint NOT NULL DEFAULT 0 CHECK (last_cost_cents >= 0),
  -- Lo que una unidad le cuesta a una obra que cobra IVA y a una exenta, con fracciones de centavo.
  -- El subtotal incluye el IVA que ya no se recupera. Vacío: se registró antes de CC-606 y no se sabe.
  last_subtotal_cents numeric(20,6) CHECK (last_subtotal_cents >= 0),
  last_total_cents numeric(20,6) CHECK (last_total_cents >= 0),
  archived_at timestamptz,
  CHECK (num_nonnulls(last_subtotal_cents, last_total_cents) <> 1 AND last_total_cents >= last_subtotal_cents)
);

CREATE TABLE suppliers (LIKE _base INCLUDING ALL,
  name text NOT NULL,
  contact_name text,
  phone text,
  email text,
  address text,
  city text,
  categories text[] NOT NULL DEFAULT '{}',
  credit_days integer NOT NULL DEFAULT 0 CHECK (credit_days >= 0),
  notes text,
  archived_at timestamptz
);

ALTER TABLE transactions ADD FOREIGN KEY (organization_id, supplier_id) REFERENCES suppliers(organization_id, id);

CREATE TABLE products (LIKE _base INCLUDING ALL,
  supplier_id uuid NOT NULL,
  material_id uuid,
  name text NOT NULL,
  unit text NOT NULL,
  category text,
  current_price_cents bigint NOT NULL CHECK (current_price_cents >= 0),
  -- Al pagarlo en efectivo, su IVA nunca se recupera.
  is_fuel boolean NOT NULL DEFAULT false,
  archived_at timestamptz,
  FOREIGN KEY (organization_id, supplier_id) REFERENCES suppliers(organization_id, id),
  FOREIGN KEY (organization_id, material_id) REFERENCES materials(organization_id, id)
);

CREATE TABLE product_prices (LIKE _base INCLUDING ALL,
  product_id uuid NOT NULL,
  price_cents bigint NOT NULL CHECK (price_cents >= 0),
  FOREIGN KEY (organization_id, product_id) REFERENCES products(organization_id, id)
);

CREATE TABLE inventory_locations (LIKE _base INCLUDING ALL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('warehouse','project')),
  project_id uuid UNIQUE,
  archived_at timestamptz,
  CHECK ((kind = 'project') = (project_id IS NOT NULL)),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

-- Cada obra es también un lugar de entrega, desde que se crea.
CREATE FUNCTION add_project_place() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO inventory_locations (id, organization_id, created_by, name, kind, project_id) VALUES (gen_random_uuid(), NEW.organization_id, NEW.created_by, NEW.name, 'project', NEW.id);
  RETURN NULL;
END $$;
CREATE TRIGGER project_place AFTER INSERT ON projects FOR EACH ROW EXECUTE FUNCTION add_project_place();

-- Precios sin IVA; el IVA se calcula sobre el subtotal del pedido.
CREATE TABLE purchase_orders (LIKE _base INCLUDING ALL,
  folio text,
  supplier_id uuid NOT NULL,
  project_id uuid,
  location_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','approved','partial','received','closed','rejected','cancelled')),
  required_date date,
  subtotal_cents bigint NOT NULL DEFAULT 0 CHECK (subtotal_cents >= 0),
  tax_rate numeric(9,6) NOT NULL DEFAULT 0.16 CHECK (tax_rate BETWEEN 0 AND 1),
  tax_cents bigint NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  notes text,
  approved_by text,
  approved_at timestamptz,
  status_reason text,
  -- Se decide al enviar: cambiar los límites no reevalúa los pedidos anteriores.
  required_approver text CHECK (required_approver IN ('manager', 'admin')),
  submitted_by text,
  submitted_on date,
  decided_by text,
  UNIQUE (organization_id, folio),
  CHECK (total_cents = subtotal_cents + tax_cents),
  FOREIGN KEY (organization_id, supplier_id) REFERENCES suppliers(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  FOREIGN KEY (organization_id, location_id) REFERENCES inventory_locations(organization_id, id)
);

CREATE TABLE purchase_order_items (LIKE _base INCLUDING ALL,
  order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  budget_category_id uuid,
  product_name text NOT NULL,
  unit text NOT NULL,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_price_cents bigint NOT NULL CHECK (unit_price_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents >= 0),
  received_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (received_quantity >= 0),
  position integer NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, order_id) REFERENCES purchase_orders(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, product_id) REFERENCES products(organization_id, id),
  FOREIGN KEY (organization_id, budget_category_id) REFERENCES budget_categories(organization_id, id)
);

CREATE TABLE receptions (LIKE _base INCLUDING ALL,
  order_id uuid NOT NULL,
  received_at timestamptz NOT NULL,
  received_by text NOT NULL,
  needs_review boolean NOT NULL DEFAULT false,
  notes text,
  -- Anulada con motivo: sigue en el historial y no cuenta. Una registrada dos veces se reconoce por excess_decision = 'duplicate'.
  voided_at timestamptz,
  voided_by text,
  void_reason text,
  CHECK (num_nulls(voided_at, voided_by, void_reason) IN (0, 3)),
  FOREIGN KEY (organization_id, order_id) REFERENCES purchase_orders(organization_id, id)
);

CREATE TABLE reception_items (LIKE _base INCLUDING ALL,
  reception_id uuid NOT NULL,
  order_item_id uuid NOT NULL,
  ok_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (ok_quantity >= 0),
  missing_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (missing_quantity >= 0),
  damaged_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (damaged_quantity >= 0),
  -- Lo que se debe por este renglón, sin IVA.
  total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  reason text,
  -- Lo que pasó de lo pedido y qué se decidió. No entra en total_cents: si se debe, vale cantidad por precio del pedido.
  excess_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (excess_quantity >= 0),
  excess_decision text CHECK (excess_decision IN ('duplicate','arrived','returned')),
  excess_decision_id uuid,
  excess_decided_by text,
  excess_decided_at timestamptz,
  CHECK (excess_quantity <= ok_quantity),
  CHECK (num_nulls(excess_decision, excess_decision_id, excess_decided_by, excess_decided_at) IN (0, 4)),
  CHECK (excess_decision IS NULL OR excess_quantity > 0),
  UNIQUE (reception_id, order_item_id),
  FOREIGN KEY (organization_id, reception_id) REFERENCES receptions(organization_id, id),
  FOREIGN KEY (organization_id, order_item_id) REFERENCES purchase_order_items(organization_id, id)
);
CREATE UNIQUE INDEX reception_items_excess_decision ON reception_items (organization_id, excess_decision_id);

CREATE TABLE payables (LIKE _base INCLUDING ALL,
  supplier_id uuid NOT NULL,
  reception_id uuid UNIQUE,
  project_id uuid,
  due_date date NOT NULL,
  subtotal_cents bigint NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents bigint NOT NULL CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents > 0),
  paid_cents bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','partial','paid','cancelled')),
  CHECK (paid_cents BETWEEN 0 AND total_cents),
  CHECK (total_cents = subtotal_cents + tax_cents),
  FOREIGN KEY (organization_id, supplier_id) REFERENCES suppliers(organization_id, id),
  FOREIGN KEY (organization_id, reception_id) REFERENCES receptions(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

CREATE TABLE payable_payments (LIKE _base INCLUDING ALL,
  payable_id uuid NOT NULL,
  paid_on date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  subtotal_cents bigint NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents bigint NOT NULL CHECK (tax_cents >= 0),
  payment_method text NOT NULL,
  cancelled_at timestamptz,
  cancel_reason text,
  -- El IVA que una entrega a bodega no recupera por este pago: es costo del material mientras el pago valga.
  lost_tax_cents bigint NOT NULL DEFAULT 0,
  CHECK (lost_tax_cents >= 0 AND lost_tax_cents <= tax_cents),
  -- La parte de su IVA que es del combustible, con cualquier forma de pago, y qué renglones de la entrega (reception_items) lo eran al registrarlo.
  fuel_tax_cents bigint NOT NULL DEFAULT 0,
  fuel_lines uuid[] NOT NULL DEFAULT '{}',
  CHECK (fuel_tax_cents >= 0 AND fuel_tax_cents <= tax_cents),
  CHECK (amount_cents = subtotal_cents + tax_cents),
  CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL)),
  FOREIGN KEY (organization_id, payable_id) REFERENCES payables(organization_id, id)
);

-- Existencia = entradas a la ubicación - salidas de la ubicación.
CREATE TABLE stock_movements (LIKE _base INCLUDING ALL,
  material_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('reception','consumption','transfer','adjustment')),
  from_location_id uuid,
  to_location_id uuid,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_cost_cents bigint NOT NULL DEFAULT 0 CHECK (unit_cost_cents >= 0),
  occurred_on date NOT NULL,
  reception_item_id uuid UNIQUE,
  -- El motivo de un ajuste, quién lleva un traslado o para qué se usó.
  reason text,
  budget_category_id uuid,
  counted_quantity numeric(14,4) CHECK (counted_quantity >= 0),
  -- De qué partida sale un traslado; budget_category_id es la de la obra que recibe.
  from_budget_category_id uuid,
  -- Si la existencia inicial de una obra ya estaba en sus gastos. Vacío: no se preguntó.
  is_in_costs boolean,
  -- Lo que vale todo el movimiento, sin y con el IVA que solo paga una obra exenta. Vacío: no se carga a nadie o no se sabe su IVA.
  subtotal_cents bigint CHECK (subtotal_cents >= 0),
  total_cents bigint CHECK (total_cents >= 0),
  -- Si el costo escrito en la existencia inicial incluye IVA. Vacío: no se preguntó.
  is_tax_included boolean,
  CHECK (from_location_id IS DISTINCT FROM to_location_id),
  CHECK (type <> 'transfer' OR (from_location_id IS NOT NULL AND to_location_id IS NOT NULL)),
  CHECK (type <> 'consumption' OR (from_location_id IS NOT NULL AND to_location_id IS NULL)),
  CHECK (type <> 'reception' OR (from_location_id IS NULL AND reception_item_id IS NOT NULL)),
  CHECK (type <> 'adjustment' OR (reason IS NOT NULL AND (from_location_id IS NULL OR to_location_id IS NULL))),
  CHECK (counted_quantity IS NULL OR type = 'adjustment'),
  CHECK (from_budget_category_id IS NULL OR type = 'transfer'),
  CHECK (is_in_costs IS NULL OR type = 'adjustment'),
  CHECK (num_nonnulls(subtotal_cents, total_cents) <> 1 AND total_cents >= subtotal_cents),
  CHECK (is_tax_included IS NULL OR type = 'adjustment'),
  FOREIGN KEY (organization_id, from_budget_category_id) REFERENCES budget_categories(organization_id, id),
  FOREIGN KEY (organization_id, budget_category_id) REFERENCES budget_categories(organization_id, id),
  FOREIGN KEY (organization_id, material_id) REFERENCES materials(organization_id, id),
  FOREIGN KEY (organization_id, from_location_id) REFERENCES inventory_locations(organization_id, id),
  FOREIGN KEY (organization_id, to_location_id) REFERENCES inventory_locations(organization_id, id),
  FOREIGN KEY (organization_id, reception_item_id) REFERENCES reception_items(organization_id, id)
);

CREATE VIEW material_stock WITH (security_invoker = true) AS
SELECT organization_id, material_id, location_id, sum(delta) AS quantity
FROM (
  SELECT organization_id, material_id, to_location_id AS location_id, quantity AS delta
    FROM stock_movements WHERE to_location_id IS NOT NULL
  UNION ALL
  SELECT organization_id, material_id, from_location_id, -quantity
    FROM stock_movements WHERE from_location_id IS NOT NULL
) m GROUP BY 1, 2, 3;

CREATE TABLE material_minimums (LIKE _base INCLUDING ALL,
  material_id uuid NOT NULL,
  location_id uuid NOT NULL,
  minimum_quantity numeric(14,4) NOT NULL CHECK (minimum_quantity >= 0),
  UNIQUE (material_id, location_id),
  FOREIGN KEY (organization_id, material_id) REFERENCES materials(organization_id, id),
  FOREIGN KEY (organization_id, location_id) REFERENCES inventory_locations(organization_id, id)
);

-- Una fila por pieza física: así un activo no puede estar en dos lugares.
CREATE TABLE assets (LIKE _base INCLUDING ALL,
  -- HER-0012: se numera por empresa, sin año.
  code text,
  name text NOT NULL,
  serial_number text,
  value_cents bigint NOT NULL DEFAULT 0 CHECK (value_cents >= 0),
  location_id uuid,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','in_use','in_transit','rented','in_repair','retired')),
  responsible_employee_id uuid,
  UNIQUE (organization_id, code),
  FOREIGN KEY (organization_id, location_id) REFERENCES inventory_locations(organization_id, id),
  FOREIGN KEY (organization_id, responsible_employee_id) REFERENCES employees(organization_id, id)
);

CREATE TABLE asset_events (LIKE _base INCLUDING ALL,
  asset_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('created','transferred','rented','returned','repair','retired')),
  to_status text CHECK (to_status IN ('available','in_use','in_transit','rented','in_repair','retired')),
  from_location_id uuid,
  to_location_id uuid,
  retire_reason text CHECK (retire_reason IN ('wear','breakage','theft','sale','other')),
  responsible_employee_id uuid,
  notes text,
  CHECK (type <> 'retired' OR retire_reason IS NOT NULL),
  FOREIGN KEY (organization_id, asset_id) REFERENCES assets(organization_id, id),
  FOREIGN KEY (organization_id, from_location_id) REFERENCES inventory_locations(organization_id, id),
  FOREIGN KEY (organization_id, to_location_id) REFERENCES inventory_locations(organization_id, id),
  FOREIGN KEY (organization_id, responsible_employee_id) REFERENCES employees(organization_id, id)
);
CREATE INDEX asset_events_by_asset ON asset_events (asset_id, created_at);

CREATE TABLE asset_rentals (LIKE _base INCLUDING ALL,
  asset_id uuid NOT NULL,
  renter_name text NOT NULL,
  rate_period text NOT NULL CHECK (rate_period IN ('day','week','month')),
  rate_cents bigint NOT NULL CHECK (rate_cents > 0),
  starts_on date NOT NULL,
  expected_return_on date NOT NULL,
  returned_on date,
  CHECK (expected_return_on >= starts_on),
  FOREIGN KEY (organization_id, asset_id) REFERENCES assets(organization_id, id)
);
CREATE UNIQUE INDEX asset_rentals_open ON asset_rentals (asset_id) WHERE returned_on IS NULL;

CREATE TABLE equipment (LIKE _base INCLUDING ALL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('machinery','vehicle')),
  ownership text NOT NULL CHECK (ownership IN ('owned','rented')),
  monthly_cost_cents bigint NOT NULL CHECK (monthly_cost_cents >= 0),
  monthly_hours numeric(8,2) NOT NULL CHECK (monthly_hours >= 0),
  meter_unit text NOT NULL CHECK (meter_unit IN ('hours','km')),
  meter_value numeric(12,2) NOT NULL CHECK (meter_value >= 0),
  maintenance_interval numeric(12,2) NOT NULL CHECK (maintenance_interval > 0),
  last_maintenance_meter numeric(12,2) NOT NULL DEFAULT 0,
  fuel_liters_per_hour numeric(8,3) NOT NULL DEFAULT 0,
  fuel_price_cents bigint NOT NULL DEFAULT 0 CHECK (fuel_price_cents >= 0),
  operator_employee_id uuid,
  project_id uuid,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','failure','maintenance','inactive','in_transit')),
  archived_at timestamptz,
  FOREIGN KEY (organization_id, operator_employee_id) REFERENCES employees(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

CREATE TABLE equipment_events (LIKE _base INCLUDING ALL,
  equipment_id uuid NOT NULL,
  project_id uuid,
  budget_category_id uuid,
  type text NOT NULL CHECK (type IN ('usage','fuel','failure','maintenance','assignment')),
  occurred_on date NOT NULL,
  until_on date CHECK (until_on >= occurred_on),
  meter_value numeric(12,2),
  hours numeric(8,2),
  liters numeric(10,3),
  cost_cents bigint NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
  failure_type text CHECK (failure_type IN ('mechanical','electrical','hydraulic','other')),
  severity text CHECK (severity IN ('minor','medium','critical')),
  service_type text CHECK (service_type IN ('preventive','repair')),
  next_meter numeric(12,2) CHECK (next_meter > meter_value),
  description text,
  resolved_at timestamptz,
  resolution text,
  -- Solo un uso se anula, con motivo: sigue en el historial y no cuenta.
  voided_at timestamptz,
  voided_by text,
  void_reason text,
  CHECK (num_nulls(voided_at, voided_by, void_reason) IN (0, 3)),
  CHECK (voided_at IS NULL OR type = 'usage'),
  CHECK (type <> 'failure' OR (severity IS NOT NULL AND failure_type IS NOT NULL)),
  CHECK ((resolved_at IS NULL) = (resolution IS NULL)),
  CHECK (budget_category_id IS NULL OR project_id IS NOT NULL),
  FOREIGN KEY (organization_id, equipment_id) REFERENCES equipment(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  FOREIGN KEY (organization_id, project_id, budget_category_id) REFERENCES budget_categories(organization_id, project_id, id)
);

CREATE TABLE cost_simulations (LIKE _base INCLUDING ALL,
  name text NOT NULL,
  description text,
  price_cents bigint NOT NULL CHECK (price_cents > 0),
  target_margin numeric(9,6) NOT NULL CHECK (target_margin >= 0 AND target_margin < 1),
  cost_cents bigint NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
  quote_id uuid,
  FOREIGN KEY (organization_id, quote_id) REFERENCES quotes(organization_id, id)
);

CREATE TABLE cost_simulation_items (LIKE _base INCLUDING ALL,
  simulation_id uuid NOT NULL,
  description text NOT NULL,
  unit text NOT NULL DEFAULT 'pza',
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_cost_cents bigint NOT NULL CHECK (unit_cost_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents >= 0),
  position integer NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, simulation_id) REFERENCES cost_simulations(organization_id, id) ON DELETE CASCADE
);

---------------------------------------------------------------- Sincronización
CREATE TABLE sync_operations (LIKE _base INCLUDING ALL,
  user_id text NOT NULL,
  device_id text NOT NULL,
  type text NOT NULL,
  payload_hash text NOT NULL,
  result jsonb NOT NULL
);

-- El orden (xid, seq) evita perder cambios de transacciones que confirman tarde.
CREATE TABLE change_log (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  xid xid8 NOT NULL DEFAULT pg_current_xact_id(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  project_id uuid,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  operation text NOT NULL CHECK (operation IN ('upsert','delete')),
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX change_log_pull ON change_log (organization_id, xid, seq);
CREATE INDEX audit_log_latest ON audit_log (organization_id, created_at DESC, id DESC);
-- Lo que se busca por su registro padre.
CREATE INDEX audit_log_by_project ON audit_log (project_id, created_at DESC) WHERE project_id IS NOT NULL;
CREATE INDEX cost_entries_by_project ON cost_entries (project_id, occurred_on);
CREATE INDEX cost_entries_by_category ON cost_entries (budget_category_id) WHERE budget_category_id IS NOT NULL;
CREATE INDEX budget_items_by_category ON budget_items (budget_category_id);
CREATE INDEX budget_items_by_project ON budget_items (project_id);
CREATE INDEX purchase_orders_by_project ON purchase_orders (project_id, status);
CREATE INDEX transactions_by_kind ON transactions (organization_id, project_id, type, status);
CREATE INDEX projects_by_client ON projects (client_id);
CREATE INDEX receivables_by_client ON receivables (client_id);
CREATE INDEX payables_by_supplier ON payables (supplier_id);
CREATE INDEX purchase_orders_by_supplier ON purchase_orders (supplier_id);
CREATE INDEX quote_items_by_quote ON quote_items (quote_id);
CREATE INDEX attendance_by_project ON attendance (project_id, work_date);
CREATE INDEX daily_log_entries_by_log ON daily_log_entries (daily_log_id);
CREATE INDEX receivable_payments_by_account ON receivable_payments (receivable_id);
CREATE INDEX payable_payments_by_account ON payable_payments (payable_id);
CREATE INDEX product_prices_by_product ON product_prices (product_id, created_at DESC);
CREATE INDEX purchase_order_items_by_order ON purchase_order_items (order_id);
CREATE INDEX purchase_order_items_by_category ON purchase_order_items (budget_category_id) WHERE budget_category_id IS NOT NULL;
CREATE INDEX receptions_by_order ON receptions (order_id);
CREATE INDEX reception_items_by_line ON reception_items (order_item_id);
CREATE INDEX stock_movements_by_material ON stock_movements (material_id, created_at DESC);
CREATE INDEX equipment_events_by_equipment ON equipment_events (equipment_id, occurred_on DESC);

---------------------------------------------------------------- Cierre de cuentas
-- La constancia de un borrado. Solo la escribe `erase_organization`, del dueño de las tablas. Sin una regla que lo permita, la app no la lee ni la cambia.
-- No lleva `organization_id`: la empresa ya no existe, y las tablas con esa columna se borran con ella.
CREATE TABLE closed_accounts (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  requested_at timestamptz NOT NULL,
  requested_by text NOT NULL,
  requested_by_name text,
  requested_by_email text,
  erased_at timestamptz NOT NULL DEFAULT now(),
  -- Cuándo dejaron de buscarse sus archivos: no quedaba ninguno y había pasado un día.
  files_erased_at timestamptz
);
ALTER TABLE closed_accounts ENABLE ROW LEVEL SECURITY;
-- La prueba de que una persona aceptó los términos, cuando su cuenta ya no existe (CC-1405): términos, punto 19.
-- Solo la escribe `erase_organization`. Sin una regla que lo permita, la app no la lee ni la cambia.
CREATE TABLE kept_acceptances (
  user_id text PRIMARY KEY,
  closed_account_id uuid NOT NULL REFERENCES closed_accounts(id),
  name text NOT NULL,
  email text NOT NULL,
  terms_version text NOT NULL,
  terms_accepted_at timestamptz NOT NULL,
  terms_ip text,
  terms_hash text,
  erased_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE kept_acceptances ENABLE ROW LEVEL SECURITY;

---------------------------------------------------------------- Reglas comunes
DROP TABLE _base;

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

-- Solo `erase_organization` borra evidencia. El ajuste lo puede escribir cualquiera; ser el dueño de las tablas, no.
CREATE FUNCTION is_erasing() RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT coalesce(current_setting('app.erasing', true) = 'on' AND current_user = (
    SELECT pg_get_userbyid(relowner) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relname = 'organizations'), false)
$$;

-- La fecha del cierre es la del día en que se pide: la app no puede adelantarla para borrar antes.
CREATE FUNCTION protect_closure_date() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.closure_requested_at IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.closure_requested_at IS DISTINCT FROM OLD.closure_requested_at)
    AND current_user <> (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = TG_RELID) THEN
    NEW.closure_requested_at := now();
  END IF;
  RETURN NEW;
END $$;

-- Borra una empresa cuyo cierre se pidió hace 30 días o más (CC-1405). La app no puede borrar lo que es evidencia:
-- esta función, del dueño de las tablas, es la única que lo hace, comprueba el plazo por su cuenta y deja la constancia.
-- Con la empresa se va la cuenta de cada persona que no esté en otra.
CREATE FUNCTION erase_organization(erased uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp SET lock_timeout = '5s' AS $$
DECLARE
  waiting regclass[];
  ready regclass[];
  t regclass;
  people text[];
  person text;
BEGIN
  PERFORM 1 FROM organizations WHERE id = erased AND closure_requested_at <= now() - interval '30 days' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CLOSURE_NOT_DUE' USING ERRCODE = 'restrict_violation'; END IF;
  PERFORM set_config('app.organization_id', erased::text, true), set_config('app.erasing', 'on', true);
  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = erased AND closure_requested_by IS NOT NULL) THEN RAISE EXCEPTION 'CLOSURE_WITHOUT_REQUESTER' USING ERRCODE = 'restrict_violation'; END IF;
  INSERT INTO closed_accounts (id, name, requested_at, requested_by, requested_by_name, requested_by_email)
  SELECT o.id, o.name, o.closure_requested_at, o.closure_requested_by, coalesce(nullif(s.name, ''), m.name), m.email
  FROM organizations o LEFT JOIN team_members m ON m.organization_id = o.id AND m.user_id = o.closure_requested_by LEFT JOIN user_settings s ON s.user_id = o.closure_requested_by
  WHERE o.id = erased;
  UPDATE organizations SET logo_file_id = NULL WHERE id = erased;
  -- Su gente, también la que ya no estaba. Una invitación sin aceptar no prueba nada: el correo pudo ser un error.
  SELECT array_agg(DISTINCT user_id) INTO people FROM team_members WHERE organization_id = erased AND user_id IS NOT NULL;

  SELECT array_agg(c.oid::regclass ORDER BY c.oid) INTO waiting
  FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'organization_id' AND NOT a.attisdropped
  WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r';
  WHILE cardinality(waiting) > 0 LOOP
    -- Primero las tablas a las que ya ninguna otra apunta.
    SELECT array_agg(one) INTO ready FROM unnest(waiting) one
    WHERE NOT EXISTS (SELECT 1 FROM pg_constraint f WHERE f.contype = 'f' AND f.confrelid = one AND f.conrelid <> one AND f.conrelid = ANY (waiting::oid[]));
    IF ready IS NULL THEN RAISE EXCEPTION 'Las tablas % se apuntan entre sí', waiting; END IF;
    FOREACH t IN ARRAY ready LOOP
      EXECUTE format('DELETE FROM %s WHERE organization_id = $1', t) USING erased;
    END LOOP;
    SELECT coalesce(array_agg(one), '{}') INTO waiting FROM unnest(waiting) one WHERE one <> ALL (ready);
  END LOOP;
  DELETE FROM organizations WHERE id = erased;

  -- Quien está entrando a otra empresa también toma su cuenta (`holdPerson`): o se le espera y se queda, o llega tarde y no entra.
  PERFORM 1 FROM auth_users WHERE id = ANY (people) ORDER BY id FOR UPDATE;
  FOREACH person IN ARRAY coalesce(people, '{}') LOOP
    -- Así la regla `own_membership` deja ver sus lugares en las demás empresas. Con uno, aunque ya no trabaje ahí, su cuenta sigue.
    PERFORM set_config('app.user_id', person, true);
    CONTINUE WHEN EXISTS (SELECT 1 FROM team_members WHERE user_id = person);
    INSERT INTO kept_acceptances (user_id, closed_account_id, name, email, terms_version, terms_accepted_at, terms_ip, terms_hash)
    SELECT id, erased, name, email, terms_version, terms_accepted_at, terms_ip, terms_hash FROM auth_users WHERE id = person AND email_verified;
    DELETE FROM auth_verifications v WHERE v.value = person OR EXISTS (SELECT 1 FROM auth_users u WHERE u.id = person AND right(v.identifier, length(u.email) + 5) = '-otp-' || u.email);
    DELETE FROM push_subscriptions WHERE user_id = person;
    DELETE FROM user_settings WHERE user_id = person;
    DELETE FROM auth_users WHERE id = person; -- con sus sesiones, contraseñas y segundo paso
  END LOOP;
END $$;
-- La app no lee `closed_accounts`: solo sabe de qué empresas, que ya no existen, faltan archivos por borrar.
CREATE FUNCTION files_to_erase() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.id FROM closed_accounts c WHERE c.files_erased_at IS NULL AND NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = c.id) ORDER BY c.erased_at;
$$;
CREATE FUNCTION files_erased(erased uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE closed_accounts SET files_erased_at = now() WHERE id = erased AND files_erased_at IS NULL AND erased_at <= now() - interval '1 day';
$$;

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
CREATE TRIGGER daily_log_file_closed BEFORE INSERT OR UPDATE OR DELETE ON file_links FOR EACH ROW EXECUTE FUNCTION protect_closed_log_file();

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
CREATE TRIGGER file_evidence BEFORE UPDATE ON files FOR EACH ROW EXECUTE FUNCTION protect_file();
-- Un recibo guarda lo que se calculó al cerrar. Su firma y su pago se registran una sola vez, y sus días ya no cambian.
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
CREATE TRIGGER payroll_item_fixed BEFORE UPDATE OR DELETE ON payroll_items FOR EACH ROW EXECUTE FUNCTION protect_payroll_item();

CREATE FUNCTION protect_signed_day() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM payroll_items WHERE id IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD.payroll_item_id END, CASE WHEN TG_OP <> 'DELETE' THEN NEW.payroll_item_id END) AND (signed_at IS NOT NULL OR paid_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'RECEIPT_IS_FIXED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER attendance_signed BEFORE INSERT OR UPDATE OR DELETE ON attendance FOR EACH ROW EXECUTE FUNCTION protect_signed_day();

-- Fuera de borrador, una estimación no cambia; una firma solo se anula.
CREATE FUNCTION protect_estimate() RETURNS trigger LANGUAGE plpgsql AS $$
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

CREATE TRIGGER estimate_fixed BEFORE UPDATE OR DELETE ON estimates FOR EACH ROW EXECUTE FUNCTION protect_estimate();

CREATE FUNCTION protect_estimate_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM estimates WHERE id IN (CASE WHEN TG_OP <> 'INSERT' THEN OLD.estimate_id END, CASE WHEN TG_OP <> 'DELETE' THEN NEW.estimate_id END) AND status <> 'draft') THEN
    RAISE EXCEPTION 'ESTIMATE_IS_FIXED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

CREATE TRIGGER estimate_item_fixed BEFORE INSERT OR UPDATE OR DELETE ON estimate_items FOR EACH ROW EXECUTE FUNCTION protect_estimate_item();

CREATE FUNCTION protect_estimate_signature() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.voided_at IS NOT NULL OR (NEW.estimate_id, NEW.party, NEW.signer_name, NEW.signature_file_id, NEW.content_hash, NEW.signed_at)
      IS DISTINCT FROM (OLD.estimate_id, OLD.party, OLD.signer_name, OLD.signature_file_id, OLD.content_hash, OLD.signed_at) THEN
    RAISE EXCEPTION 'SIGNATURE_IS_FIXED' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER estimate_signature_fixed BEFORE UPDATE OR DELETE ON estimate_signatures FOR EACH ROW EXECUTE FUNCTION protect_estimate_signature();

DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables x USING (table_schema, table_name)
    WHERE c.table_schema = 'public' AND c.column_name = 'version' AND x.table_type = 'BASE TABLE' AND c.table_name <> 'organizations'
  LOOP
    EXECUTE format('ALTER TABLE %I ADD FOREIGN KEY (organization_id) REFERENCES organizations(id)', t);
    IF t IN ('audit_log','cost_entries','payroll_item_lines','payroll_item_days','stock_movements','daily_log_notes','product_prices','asset_events','sync_operations','subscription_consents','subscription_payments') THEN
      EXECUTE format('CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_change()', t);
    ELSE
      EXECUTE format('CREATE TRIGGER touch BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_row()', t);
    END IF;
  END LOOP;

  CREATE TRIGGER touch BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION touch_row();
  CREATE TRIGGER closure_date BEFORE INSERT OR UPDATE OF closure_requested_at ON organizations FOR EACH ROW EXECUTE FUNCTION protect_closure_date();

  -- Las protecciones contra borrar dejan pasar ese borrado. Así no hay que apagarlas, que haría esperar a las demás empresas.
  FOR t IN SELECT pg_get_triggerdef(g.oid) FROM pg_trigger g JOIN pg_class c ON c.oid = g.tgrelid
    WHERE c.relnamespace = 'public'::regnamespace AND NOT g.tgisinternal AND g.tgtype & 8 = 8 -- 8: DELETE
  LOOP
    EXECUTE replace(replace(t, 'CREATE TRIGGER', 'CREATE OR REPLACE TRIGGER'), ' EXECUTE FUNCTION', ' WHEN (NOT is_erasing()) EXECUTE FUNCTION');
  END LOOP;

  -- Aislamiento por empresa en toda tabla que tenga organization_id. La subconsulta se responde una vez por consulta, no por fila.
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables x USING (table_schema, table_name)
    WHERE c.table_schema = 'public' AND c.column_name = 'organization_id' AND x.table_type = 'BASE TABLE'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant ON %I USING (organization_id = (SELECT nullif(current_setting('app.organization_id', true), '')::uuid))$p$, t);
  END LOOP;
END $$;

-- Elegir empresa: la persona encuentra sus propias membresías, solo para leerlas.
CREATE POLICY own_membership ON team_members FOR SELECT USING (user_id = (SELECT nullif(current_setting('app.user_id', true), '')));
CREATE INDEX team_members_user_idx ON team_members (user_id);

-- La aceptación de los términos no se cambia.
CREATE TRIGGER keep_acceptance BEFORE UPDATE ON auth_users FOR EACH ROW
  WHEN ((OLD.id, OLD.terms_version, OLD.terms_accepted_at, OLD.terms_ip, OLD.terms_hash) IS DISTINCT FROM (NEW.id, NEW.terms_version, NEW.terms_accepted_at, NEW.terms_ip, NEW.terms_hash)
    OR (OLD.email_verified AND NOT NEW.email_verified)) EXECUTE FUNCTION forbid_change();
-- La app no adelanta la espera ni vuelve a abrir una solicitud que terminó.
CREATE TRIGGER starts_now BEFORE INSERT ON auth_two_step_removals FOR EACH ROW WHEN (NEW.requested_at <> now() OR num_nonnulls(NEW.cancelled_at, NEW.applied_at, NEW.told_at) > 0) EXECUTE FUNCTION forbid_change();
CREATE TRIGGER keep_removal BEFORE UPDATE ON auth_two_step_removals FOR EACH ROW
  WHEN ((OLD.id, OLD.user_id, OLD.two_factor_id, OLD.requested_at) IS DISTINCT FROM (NEW.id, NEW.user_id, NEW.two_factor_id, NEW.requested_at)
    OR NEW.applied_at > now() OR OLD.cancelled_at IS NOT NULL OR OLD.told_at IS NOT NULL OR (OLD.applied_at IS NOT NULL AND NEW.applied_at IS DISTINCT FROM OLD.applied_at)) EXECUTE FUNCTION forbid_change();
-- Una cuenta verificada no se borra, porque otra con el mismo correo reemplazaría su aceptación. Un registro sin verificar sí.
CREATE FUNCTION keep_verified_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.email_verified THEN RAISE EXCEPTION 'IMMUTABLE_RECORD' USING ERRCODE = 'restrict_violation'; END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER keep_verified_account BEFORE DELETE ON auth_users FOR EACH ROW WHEN (NOT is_erasing()) EXECUTE FUNCTION keep_verified_account();

-- Anotar el último acceso no cuenta como cambio de la persona.
DROP TRIGGER touch ON team_members;
CREATE TRIGGER touch BEFORE UPDATE ON team_members FOR EACH ROW WHEN (OLD.last_access_at IS NOT DISTINCT FROM NEW.last_access_at) EXECUTE FUNCTION touch_row();

-- Al borrar una empresa (CC-1405), lo que la ley pide conservar se copia antes a `kept_billing`.
CREATE FUNCTION keep_billing() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO kept_billing (id, company_id, company_name, kind, record)
  SELECT OLD.id, o.id, o.name, TG_ARGV[0], to_jsonb(OLD) - ARRAY['id','organization_id','updated_at','version','ip_address'] FROM organizations o WHERE o.id = OLD.organization_id;
  RETURN OLD;
END $$;
CREATE TRIGGER keep_billing BEFORE DELETE ON subscription_consents FOR EACH ROW WHEN (is_erasing()) EXECUTE FUNCTION keep_billing('consent');
CREATE TRIGGER keep_billing BEFORE DELETE ON subscription_payments FOR EACH ROW WHEN (is_erasing()) EXECUTE FUNCTION keep_billing('payment');
-- Y su cliente en el proveedor: solo los cobros de ese cliente se pueden agregar después.
CREATE FUNCTION keep_customer() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO kept_billing (id, company_id, company_name, kind, record)
  SELECT OLD.id, o.id, o.name, 'customer', jsonb_build_object('provider_customer_id', OLD.provider_customer_id) FROM organizations o WHERE o.id = OLD.organization_id;
  RETURN OLD;
END $$;
CREATE TRIGGER keep_billing BEFORE DELETE ON subscriptions FOR EACH ROW WHEN (is_erasing() AND OLD.provider_customer_id IS NOT NULL) EXECUTE FUNCTION keep_customer();
-- Una empresa con un plan vivo en el proveedor no se borra: se le seguiría cobrando.
CREATE FUNCTION forbid_alive_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'PLAN_STILL_ALIVE' USING ERRCODE = 'restrict_violation';
END $$;
CREATE TRIGGER alive_plan BEFORE DELETE ON subscriptions FOR EACH ROW WHEN (OLD.provider_subscription_id IS NOT NULL) EXECUTE FUNCTION forbid_alive_plan();
-- Un cobro que el proveedor confirma cuando la empresa ya no existe también se conserva, una sola vez.
CREATE UNIQUE INDEX kept_payments ON kept_billing ((record ->> 'provider_invoice_id')) WHERE kind = 'payment';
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
```

## Uso desde la aplicación

La aplicación se conecta con un rol sin `SUPERUSER` ni `BYPASSRLS`. Cada petición abre una transacción y fija la empresa solo para ella:

```sql
BEGIN;
SELECT set_config('app.organization_id', '00000000-0000-0000-0000-000000000001', true);
-- consultas de la petición
COMMIT;
```

Sin ese valor, las consultas devuelven cero filas. `organizations`, las tablas `auth_`, `user_settings`, `push_subscriptions` y `webhook_events` no tienen esta protección, porque se consultan antes de conocer la empresa o no pertenecen a una: solo se leen desde el módulo de acceso y el de avisos externos.

**Webhook de cobros.** Al contratar, el servidor guarda `organization_id` en los metadatos de la suscripción del proveedor. El webhook verifica la firma y consulta la suscripción al proveedor: del aviso solo usa su id y el de la suscripción. Toma la empresa de esos metadatos, fija `app.organization_id`, registra el evento en `webhook_events` y comprueba que `provider_customer_id` coincida. Si no coincide, no aplica el cambio y genera una alerta.

### Folios

Se asignan en la misma transacción que emite el documento. Dos peticiones simultáneas se forman y obtienen números distintos.

```sql
INSERT INTO folio_counters (organization_id, prefix, year, last_value)
VALUES ('00000000-0000-0000-0000-000000000001', 'COT', 2026, 1)
ON CONFLICT (organization_id, prefix, year)
DO UPDATE SET last_value = folio_counters.last_value + 1
RETURNING last_value;
```

| Documento | Formato | Se asigna al |
| --- | --- | --- |
| Cotización | `COT-2026-0001` | Compartir por primera vez. El PDF de un borrador sin folio dice "Borrador" |
| Movimiento | `TRX-2026-000001` | Aceptarlo el servidor |
| Pedido | `PED-2026-0001` | Enviarlo a aprobación o aprobarse directo |
| Estimación | `EST-2026-001` | Enviar |
| Bitácora | `BIT-2026-0001` | Cerrar |

## Reglas que valida la aplicación

La base protege la integridad de cada fila. Estas reglas cruzan tablas y se validan en el servicio, dentro de una transacción y bloqueando la fila padre con `SELECT ... FOR UPDATE`:

- Lo estimado por concepto, sin contar rechazadas ni canceladas, no supera lo presupuestado. Se bloquea el proyecto.
- La amortización acumulada no supera el anticipo **cobrado**, sin IVA. Se bloquea el proyecto.
- La suma de pagos vigentes coincide con `paid_cents`. Se bloquea la cuenta.
- Los renglones de un recibo suman su `gross_cents`. Se comprueba al guardarlos, en el cierre.
- Una asistencia con `payroll_item_id` no se edita ni se paga otra vez. Se bloquean las asistencias del periodo.
- La cantidad recibida se actualiza bloqueando el renglón del pedido. Si excede lo pedido, se guarda con `needs_review = true` y `excess_quantity` dice cuánto pasó en cada renglón. Decidirlo o anular una entrega bloquea la obra, el pedido, sus cuentas y los materiales, en ese orden.
- Al completar la cantidad presupuestada de un concepto, su importe es lo que resta del renglón; al completar todos, la estimación suma `projects.rounding_cents`. Así, estimar 100 % iguala el presupuesto aprobado.
- La partida de un renglón de pedido pertenece a la obra del pedido.
- Al ligar un archivo se consulta el registro destino dentro de la misma transacción. RLS oculta los de otra empresa y la liga se rechaza con `404`.
- Una prenómina no se cierra si falta la lista de algún día laborable; ver [08](08-estados-y-flujos.md#prenómina).
- Siempre queda al menos un Admin activo. Se bloquea la empresa.
- El contador de un equipo no retrocede, salvo al anular su último uso: vuelve a la lectura anterior. Se bloquea la obra y después el equipo.
- Los archivos ligados a una bitácora cerrada o a un recibo firmado no se cambian ni se desligan. Se bloquea la bitácora o el recibo.
- Todo cambio de una entidad sincronizable escribe en `change_log` en la misma transacción.

Los registros inmutables se corrigen con otro registro: un movimiento contrario o un `cost_entries` de tipo `reversal`, cuyo `source_id` es el registro revertido.

## Correspondencia con el esquema documentado

| Antes | Ahora | Cambio |
| --- | --- | --- |
| `org_id` u `organization_id` | `organization_id` | Un solo nombre |
| `quote_concepts` | `quote_items` | Agrega costo unitario separado del precio |
| `concepts_catalog` | `concepts` | Catálogo por empresa, no compartido |
| `advance_payments` | `receivables` con `source_type = 'advance'` | El anticipo pertenece al proyecto |
| `estimates.client_signature` | `estimate_signatures` | Conserva firmante, fecha y contenido firmado |
| `purchase_order_receptions` | `receptions` y `reception_items` | Una recepción agrupa varios renglones |
| `daily_log_activities`, `_materials`, `_incidents` | `daily_log_entries` | Una tabla con `kind` |
| `photos`, `receipt_url`, `photo_urls` | `files` y `file_links` | Archivos privados y reutilizables |
| `budget_items.category` | `budget_categories` | La partida es un registro propio; los costos se ligan a ella y no a un concepto |
| `progress_entries` | `estimate_items` | El avance físico sale de lo estimado |
| `inventory_items`, `inventory_stock` | `materials`, `material_stock`, `assets` | Separa material y herramienta |
| `cost_simulations.user_id` | `created_by` y `organization_id` | Agrega aislamiento y dinero en centavos |
| Estados en español en `estimates` | Códigos en inglés | Uniformidad con el resto |
