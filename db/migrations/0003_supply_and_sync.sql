---------------------------------------------------------------- Suministro
-- Material maestro: permite comparar el mismo producto entre proveedores.
CREATE TABLE materials (LIKE maintenance.base INCLUDING ALL,
  name text NOT NULL,
  unit text NOT NULL,
  category text,
  last_cost_cents bigint NOT NULL DEFAULT 0,
  archived_at timestamptz
);

CREATE TABLE suppliers (LIKE maintenance.base INCLUDING ALL,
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

CREATE TABLE products (LIKE maintenance.base INCLUDING ALL,
  supplier_id uuid NOT NULL,
  material_id uuid,
  name text NOT NULL,
  unit text NOT NULL,
  category text,
  current_price_cents bigint NOT NULL CHECK (current_price_cents >= 0),
  archived_at timestamptz,
  FOREIGN KEY (organization_id, supplier_id) REFERENCES suppliers(organization_id, id),
  FOREIGN KEY (organization_id, material_id) REFERENCES materials(organization_id, id)
);

CREATE TABLE product_prices (LIKE maintenance.base INCLUDING ALL,
  product_id uuid NOT NULL,
  price_cents bigint NOT NULL CHECK (price_cents >= 0),
  FOREIGN KEY (organization_id, product_id) REFERENCES products(organization_id, id)
);

CREATE TABLE inventory_locations (LIKE maintenance.base INCLUDING ALL,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('warehouse','project')),
  project_id uuid UNIQUE,
  archived_at timestamptz,
  CHECK ((kind = 'project') = (project_id IS NOT NULL)),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

-- Precios sin IVA; el IVA se calcula sobre el subtotal del pedido.
CREATE TABLE purchase_orders (LIKE maintenance.base INCLUDING ALL,
  folio text,
  supplier_id uuid NOT NULL,
  project_id uuid,
  location_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','approved','partial','received','closed','rejected','cancelled')),
  required_date date,
  subtotal_cents bigint NOT NULL DEFAULT 0,
  tax_cents bigint NOT NULL DEFAULT 0,
  total_cents bigint NOT NULL DEFAULT 0,
  notes text,
  approved_by text,
  approved_at timestamptz,
  status_reason text,
  UNIQUE (organization_id, folio),
  CHECK (total_cents = subtotal_cents + tax_cents),
  FOREIGN KEY (organization_id, supplier_id) REFERENCES suppliers(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  FOREIGN KEY (organization_id, location_id) REFERENCES inventory_locations(organization_id, id)
);

CREATE TABLE purchase_order_items (LIKE maintenance.base INCLUDING ALL,
  order_id uuid NOT NULL,
  product_id uuid NOT NULL,
  budget_category_id uuid,
  product_name text NOT NULL,
  unit text NOT NULL,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_price_cents bigint NOT NULL,
  total_cents bigint NOT NULL,
  received_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (received_quantity >= 0),
  FOREIGN KEY (organization_id, order_id) REFERENCES purchase_orders(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, product_id) REFERENCES products(organization_id, id),
  FOREIGN KEY (organization_id, budget_category_id) REFERENCES budget_categories(organization_id, id)
);

CREATE TABLE receptions (LIKE maintenance.base INCLUDING ALL,
  order_id uuid NOT NULL,
  received_at timestamptz NOT NULL,
  received_by text NOT NULL,
  needs_review boolean NOT NULL DEFAULT false,
  notes text,
  FOREIGN KEY (organization_id, order_id) REFERENCES purchase_orders(organization_id, id)
);

CREATE TABLE reception_items (LIKE maintenance.base INCLUDING ALL,
  reception_id uuid NOT NULL,
  order_item_id uuid NOT NULL,
  ok_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (ok_quantity >= 0),
  missing_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (missing_quantity >= 0),
  damaged_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (damaged_quantity >= 0),
  reason text,
  UNIQUE (reception_id, order_item_id),
  FOREIGN KEY (organization_id, reception_id) REFERENCES receptions(organization_id, id),
  FOREIGN KEY (organization_id, order_item_id) REFERENCES purchase_order_items(organization_id, id)
);

CREATE TABLE payables (LIKE maintenance.base INCLUDING ALL,
  supplier_id uuid NOT NULL,
  reception_id uuid UNIQUE,
  project_id uuid,
  due_date date NOT NULL,
  subtotal_cents bigint NOT NULL,
  tax_cents bigint NOT NULL,
  total_cents bigint NOT NULL CHECK (total_cents > 0),
  paid_cents bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','partial','paid','cancelled')),
  CHECK (paid_cents BETWEEN 0 AND total_cents),
  CHECK (total_cents = subtotal_cents + tax_cents),
  FOREIGN KEY (organization_id, supplier_id) REFERENCES suppliers(organization_id, id),
  FOREIGN KEY (organization_id, reception_id) REFERENCES receptions(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

CREATE TABLE payable_payments (LIKE maintenance.base INCLUDING ALL,
  payable_id uuid NOT NULL,
  paid_on date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  subtotal_cents bigint NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents bigint NOT NULL CHECK (tax_cents >= 0),
  payment_method text NOT NULL,
  cancelled_at timestamptz,
  cancel_reason text,
  CHECK (amount_cents = subtotal_cents + tax_cents),
  CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL)),
  FOREIGN KEY (organization_id, payable_id) REFERENCES payables(organization_id, id)
);

-- Existencia = entradas a la ubicación - salidas de la ubicación.
CREATE TABLE stock_movements (LIKE maintenance.base INCLUDING ALL,
  material_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('reception','consumption','transfer','adjustment')),
  from_location_id uuid,
  to_location_id uuid,
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_cost_cents bigint NOT NULL DEFAULT 0,
  occurred_on date NOT NULL,
  reception_item_id uuid UNIQUE,
  reason text,
  CHECK (from_location_id IS DISTINCT FROM to_location_id),
  CHECK (type <> 'transfer' OR (from_location_id IS NOT NULL AND to_location_id IS NOT NULL)),
  CHECK (type <> 'consumption' OR (from_location_id IS NOT NULL AND to_location_id IS NULL)),
  CHECK (type <> 'reception' OR (from_location_id IS NULL AND reception_item_id IS NOT NULL)),
  CHECK (type <> 'adjustment' OR (reason IS NOT NULL AND (from_location_id IS NULL OR to_location_id IS NULL))),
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

CREATE TABLE material_minimums (LIKE maintenance.base INCLUDING ALL,
  material_id uuid NOT NULL,
  location_id uuid NOT NULL,
  minimum_quantity numeric(14,4) NOT NULL CHECK (minimum_quantity >= 0),
  UNIQUE (material_id, location_id),
  FOREIGN KEY (organization_id, material_id) REFERENCES materials(organization_id, id),
  FOREIGN KEY (organization_id, location_id) REFERENCES inventory_locations(organization_id, id)
);

-- Una fila por pieza física: así un activo no puede estar en dos lugares.
CREATE TABLE assets (LIKE maintenance.base INCLUDING ALL,
  name text NOT NULL,
  serial_number text,
  value_cents bigint NOT NULL DEFAULT 0,
  location_id uuid,
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','in_use','in_transit','rented','in_repair','retired')),
  FOREIGN KEY (organization_id, location_id) REFERENCES inventory_locations(organization_id, id)
);

CREATE TABLE asset_events (LIKE maintenance.base INCLUDING ALL,
  asset_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('created','transferred','rented','returned','repair','retired')),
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

CREATE TABLE asset_rentals (LIKE maintenance.base INCLUDING ALL,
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

CREATE TABLE equipment (LIKE maintenance.base INCLUDING ALL,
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
  fuel_price_cents bigint NOT NULL DEFAULT 0,
  operator_employee_id uuid,
  project_id uuid,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','failure','maintenance','inactive','in_transit')),
  FOREIGN KEY (organization_id, operator_employee_id) REFERENCES employees(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

CREATE TABLE equipment_events (LIKE maintenance.base INCLUDING ALL,
  equipment_id uuid NOT NULL,
  project_id uuid,
  budget_category_id uuid,
  type text NOT NULL CHECK (type IN ('usage','fuel','failure','maintenance','assignment')),
  occurred_on date NOT NULL,
  meter_value numeric(12,2),
  hours numeric(8,2),
  liters numeric(10,3),
  cost_cents bigint NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
  failure_type text CHECK (failure_type IN ('mechanical','electrical','hydraulic','other')),
  severity text CHECK (severity IN ('minor','medium','critical')),
  description text,
  resolved_at timestamptz,
  resolution text,
  CHECK (type <> 'failure' OR (severity IS NOT NULL AND failure_type IS NOT NULL)),
  CHECK ((resolved_at IS NULL) = (resolution IS NULL)),
  CHECK (budget_category_id IS NULL OR project_id IS NOT NULL),
  FOREIGN KEY (organization_id, equipment_id) REFERENCES equipment(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id),
  FOREIGN KEY (organization_id, project_id, budget_category_id) REFERENCES budget_categories(organization_id, project_id, id)
);

CREATE TABLE cost_simulations (LIKE maintenance.base INCLUDING ALL,
  name text NOT NULL,
  description text,
  price_cents bigint NOT NULL CHECK (price_cents > 0),
  target_margin numeric(9,6) NOT NULL CHECK (target_margin >= 0 AND target_margin < 1),
  cost_cents bigint NOT NULL DEFAULT 0,
  quote_id uuid,
  FOREIGN KEY (organization_id, quote_id) REFERENCES quotes(organization_id, id)
);

CREATE TABLE cost_simulation_items (LIKE maintenance.base INCLUDING ALL,
  simulation_id uuid NOT NULL,
  description text NOT NULL,
  unit text NOT NULL DEFAULT 'pza',
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  unit_cost_cents bigint NOT NULL,
  total_cents bigint NOT NULL,
  position integer NOT NULL DEFAULT 0,
  FOREIGN KEY (organization_id, simulation_id) REFERENCES cost_simulations(organization_id, id) ON DELETE CASCADE
);

---------------------------------------------------------------- Sincronización
CREATE TABLE sync_operations (LIKE maintenance.base INCLUDING ALL,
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

CALL maintenance.apply_common_rules();
