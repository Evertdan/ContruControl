-- Los ajustes y redondeos sí pueden ser negativos.
ALTER TABLE organizations
  ADD CHECK (auto_approve_limit_cents >= 0),
  ADD CHECK (manager_approve_limit_cents >= 0);
ALTER TABLE quotes
  ADD CHECK (cost_cents >= 0),
  ADD CHECK (items_cents >= 0),
  ADD CHECK (subtotal_cents >= 0),
  ADD CHECK (tax_cents >= 0),
  ADD CHECK (total_cents >= 0);
ALTER TABLE quote_items
  ADD CHECK (total_cents >= 0);
ALTER TABLE budget_items
  ADD CHECK (total_cost_cents >= 0),
  ADD CHECK (total_price_cents >= 0);
ALTER TABLE estimates
  ADD CHECK (subtotal_cents >= 0),
  ADD CHECK (tax_cents >= 0),
  ADD CHECK (total_cents >= 0);
ALTER TABLE estimate_items
  ADD CHECK (unit_price_cents >= 0),
  ADD CHECK (total_cents >= 0);
ALTER TABLE transactions
  ADD CHECK (subtotal_cents >= 0);
ALTER TABLE receivables
  ADD CHECK (subtotal_cents >= 0);
ALTER TABLE employees
  ADD CHECK (overtime_rate_cents >= 0);
ALTER TABLE payroll_items
  ADD CHECK (gross_cents >= 0);
ALTER TABLE attendance
  ADD CHECK (daily_wage_cents >= 0),
  ADD CHECK (overtime_rate_cents >= 0);
ALTER TABLE materials
  ADD CHECK (last_cost_cents >= 0);
ALTER TABLE purchase_orders
  ADD CHECK (subtotal_cents >= 0),
  ADD CHECK (tax_cents >= 0),
  ADD CHECK (total_cents >= 0);
ALTER TABLE purchase_order_items
  ADD CHECK (unit_price_cents >= 0),
  ADD CHECK (total_cents >= 0);
ALTER TABLE payables
  ADD CHECK (subtotal_cents >= 0),
  ADD CHECK (tax_cents >= 0);
ALTER TABLE stock_movements
  ADD CHECK (unit_cost_cents >= 0);
ALTER TABLE assets
  ADD CHECK (value_cents >= 0);
ALTER TABLE equipment
  ADD CHECK (fuel_price_cents >= 0);
ALTER TABLE cost_simulations
  ADD CHECK (cost_cents >= 0);
ALTER TABLE cost_simulation_items
  ADD CHECK (unit_cost_cents >= 0),
  ADD CHECK (total_cents >= 0);
