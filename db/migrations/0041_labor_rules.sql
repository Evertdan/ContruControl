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
--> statement-breakpoint
-- La app solo las lee: se cambian con una migración.
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'cc_app') THEN
    REVOKE ALL ON labor_rules, labor_trade_minimums FROM cc_app;
    GRANT SELECT ON labor_rules, labor_trade_minimums TO cc_app;
  END IF;
END $$;
--> statement-breakpoint
INSERT INTO labor_rules (starts_on, week_hours, double_hours, triple_hours, general_minimum_cents, border_minimum_cents) VALUES
  ('2027-01-01', 46, 9, 4, 34812, 46291),
  ('2028-01-01', 44, 10, 4, NULL, NULL),
  ('2029-01-01', 42, 11, 4, NULL, NULL),
  ('2030-01-01', 40, 12, 4, NULL, NULL);
INSERT INTO labor_trade_minimums (starts_on, trade, minimum_cents) VALUES ('2027-01-01', 'mason', 40160);
--> statement-breakpoint
ALTER TABLE organizations
  ADD COLUMN monday_hours numeric(4,2) NOT NULL DEFAULT 8 CHECK (monday_hours BETWEEN 0 AND 24),
  ADD COLUMN tuesday_hours numeric(4,2) NOT NULL DEFAULT 8 CHECK (tuesday_hours BETWEEN 0 AND 24),
  ADD COLUMN wednesday_hours numeric(4,2) NOT NULL DEFAULT 8 CHECK (wednesday_hours BETWEEN 0 AND 24),
  ADD COLUMN thursday_hours numeric(4,2) NOT NULL DEFAULT 8 CHECK (thursday_hours BETWEEN 0 AND 24),
  ADD COLUMN friday_hours numeric(4,2) NOT NULL DEFAULT 8 CHECK (friday_hours BETWEEN 0 AND 24),
  ADD COLUMN saturday_hours numeric(4,2) NOT NULL DEFAULT 6 CHECK (saturday_hours BETWEEN 0 AND 24),
  ADD COLUMN sunday_hours numeric(4,2) NOT NULL DEFAULT 0 CHECK (sunday_hours BETWEEN 0 AND 24),
  -- NULL: la empresa no ha contestado.
  ADD COLUMN wage_includes_rest boolean,
  ADD COLUMN wage_zone text NOT NULL DEFAULT 'general' CHECK (wage_zone IN ('general','border'));
--> statement-breakpoint
-- NULL en el descanso: como diga la empresa. El oficio es una clave de labor_trade_minimums.trade.
ALTER TABLE employees
  ADD COLUMN wage_includes_rest boolean,
  ADD COLUMN trade text CHECK (trade ~ '\S');
