-- El sueldo de cada trabajador desde cada día, para que una lista tardía pague el del día trabajado (CC-807).
CREATE TABLE employee_wages (LIKE maintenance.base INCLUDING ALL,
  employee_id uuid NOT NULL,
  -- El primero empieza el 2000-01-01, antes que cualquier lista.
  starts_on date NOT NULL,
  daily_wage_cents bigint NOT NULL CHECK (daily_wage_cents > 0),
  -- NULL: ese sueldo no pagaba horas extra.
  overtime_rate_cents bigint CHECK (overtime_rate_cents > 0),
  UNIQUE (employee_id, starts_on),
  FOREIGN KEY (organization_id, employee_id) REFERENCES employees(organization_id, id)
);
--> statement-breakpoint
-- La política por empresa también limita al dueño de las tablas: sin esto no copiaría a nadie. La tabla nueva la recibe al final.
ALTER TABLE employees NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Quien ya estaba conserva su sueldo de hoy para cualquier día: ningún importe cambia.
INSERT INTO employee_wages (id, organization_id, created_by, employee_id, starts_on, daily_wage_cents, overtime_rate_cents)
SELECT gen_random_uuid(), organization_id, created_by, id, '2000-01-01', daily_wage_cents, CASE WHEN pays_overtime THEN overtime_rate_cents END FROM employees;
--> statement-breakpoint
ALTER TABLE employees FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CALL maintenance.apply_common_rules();
