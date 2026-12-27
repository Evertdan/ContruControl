---------------------------------------------------------------- Finanzas
CREATE TABLE transactions (LIKE maintenance.base INCLUDING ALL,
  folio text,
  project_id uuid,
  budget_category_id uuid,
  supplier_id uuid,
  replaces_id uuid UNIQUE,
  type text NOT NULL CHECK (type IN ('income','expense')),
  category text NOT NULL,
  description text NOT NULL CHECK (length(description) >= 3),
  occurred_on date NOT NULL,
  subtotal_cents bigint NOT NULL,
  tax_cents bigint NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents > 0),
  payment_method text NOT NULL CHECK (payment_method IN ('cash','transfer','debit_card','credit_card','check')),
  has_invoice boolean NOT NULL DEFAULT false,
  source_type text NOT NULL DEFAULT 'direct' CHECK (source_type IN ('direct','receivable_payment','payable_payment','payroll','salary_advance','equipment_event')),
  source_id uuid,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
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
CREATE INDEX transactions_by_date ON transactions (organization_id, occurred_on DESC);
CREATE INDEX transactions_by_project ON transactions (project_id, status);

CREATE TABLE cost_entries (LIKE maintenance.base INCLUDING ALL,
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

CREATE TABLE receivables (LIKE maintenance.base INCLUDING ALL,
  client_id uuid,
  debtor_name text NOT NULL,
  project_id uuid,
  source_type text NOT NULL CHECK (source_type IN ('advance','estimate','asset_rental','other')),
  source_id uuid,
  description text NOT NULL,
  due_date date NOT NULL,
  subtotal_cents bigint NOT NULL,
  tax_cents bigint NOT NULL DEFAULT 0 CHECK (tax_cents >= 0),
  total_cents bigint NOT NULL CHECK (total_cents > 0),
  paid_cents bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','partial','paid','cancelled')),
  UNIQUE (source_type, source_id),
  -- Un anticipo no lleva source_id: una obra puede tener varios.
  CHECK (source_type <> 'advance' OR (project_id IS NOT NULL AND source_id IS NULL)),
  CHECK (source_type <> 'estimate' OR source_id IS NOT NULL),
  CHECK (paid_cents BETWEEN 0 AND total_cents),
  CHECK (total_cents = subtotal_cents + tax_cents),
  FOREIGN KEY (organization_id, client_id) REFERENCES clients(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

CREATE TABLE receivable_payments (LIKE maintenance.base INCLUDING ALL,
  receivable_id uuid NOT NULL,
  paid_on date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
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
CREATE TABLE employees (LIKE maintenance.base INCLUDING ALL,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'site' CHECK (kind IN ('site','office')),
  category text NOT NULL,
  daily_wage_cents bigint NOT NULL CHECK (daily_wage_cents > 0),
  work_hours numeric(4,2) NOT NULL DEFAULT 8,
  lunch_hours numeric(4,2) NOT NULL DEFAULT 1,
  pays_overtime boolean NOT NULL DEFAULT false,
  overtime_rate_cents bigint,
  phone text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','resting','sick','injured','terminated')),
  CHECK (NOT pays_overtime OR coalesce(overtime_rate_cents, 0) > 0)
);

CREATE TABLE employee_projects (LIKE maintenance.base INCLUDING ALL,
  employee_id uuid NOT NULL,
  project_id uuid NOT NULL,
  removed_at timestamptz,
  UNIQUE (employee_id, project_id),
  FOREIGN KEY (organization_id, employee_id) REFERENCES employees(organization_id, id),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

CREATE TABLE payroll_periods (LIKE maintenance.base INCLUDING ALL,
  -- NULL: el periodo abarca todas las obras.
  project_id uuid,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','closed','paid','cancelled')),
  closed_at timestamptz,
  CHECK (ends_on >= starts_on),
  FOREIGN KEY (organization_id, project_id) REFERENCES projects(organization_id, id)
);

CREATE TABLE payroll_items (LIKE maintenance.base INCLUDING ALL,
  period_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  full_days integer NOT NULL,
  half_days integer NOT NULL,
  overtime_hours numeric(6,2) NOT NULL,
  gross_cents bigint NOT NULL,
  deductions_cents bigint NOT NULL DEFAULT 0 CHECK (deductions_cents >= 0),
  net_cents bigint NOT NULL,
  signature_file_id uuid,
  signed_at timestamptz,
  paid_at timestamptz,
  UNIQUE (period_id, employee_id),
  CHECK (net_cents >= 0 AND net_cents = gross_cents - deductions_cents),
  FOREIGN KEY (organization_id, period_id) REFERENCES payroll_periods(organization_id, id),
  FOREIGN KEY (organization_id, employee_id) REFERENCES employees(organization_id, id),
  FOREIGN KEY (organization_id, signature_file_id) REFERENCES files(organization_id, id)
);

-- El sueldo se copia al pasar lista: cambiarlo después no altera el pasado.
CREATE TABLE attendance (LIKE maintenance.base INCLUDING ALL,
  employee_id uuid NOT NULL,
  project_id uuid NOT NULL,
  budget_category_id uuid,
  work_date date NOT NULL,
  day_fraction numeric(2,1) NOT NULL CHECK (day_fraction IN (0, 0.5, 1)),
  entry_time time,
  exit_time time,
  overtime_hours numeric(4,2) NOT NULL DEFAULT 0 CHECK (overtime_hours BETWEEN 0 AND 16),
  daily_wage_cents bigint NOT NULL,
  overtime_rate_cents bigint NOT NULL DEFAULT 0,
  payroll_item_id uuid,
  UNIQUE (employee_id, project_id, work_date),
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

CREATE TABLE salary_advances (LIKE maintenance.base INCLUDING ALL,
  employee_id uuid NOT NULL,
  given_on date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  recovered_cents bigint NOT NULL DEFAULT 0,
  notes text,
  cancelled_at timestamptz,
  CHECK (recovered_cents BETWEEN 0 AND amount_cents),
  FOREIGN KEY (organization_id, employee_id) REFERENCES employees(organization_id, id)
);

CREATE TABLE salary_advance_deductions (LIKE maintenance.base INCLUDING ALL,
  advance_id uuid NOT NULL,
  payroll_item_id uuid NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  UNIQUE (advance_id, payroll_item_id),
  FOREIGN KEY (organization_id, advance_id) REFERENCES salary_advances(organization_id, id),
  FOREIGN KEY (organization_id, payroll_item_id) REFERENCES payroll_items(organization_id, id)
);

CALL maintenance.apply_common_rules();
