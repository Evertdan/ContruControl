-- Los renglones de un recibo, como se calcularon al cerrar: no cambian aunque cambien las reglas (CC-807).
-- Los recibos cerrados antes no tienen: se siguen calculando con sus asistencias.
CREATE TABLE payroll_item_lines (LIKE maintenance.base INCLUDING ALL,
  payroll_item_id uuid NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  -- full, half u overtime. Sin lista cerrada: vendrán otros, como el descanso y el festivo.
  kind text NOT NULL CHECK (kind ~ '\S'),
  quantity numeric(14,4) NOT NULL CHECK (quantity > 0),
  rate_cents bigint NOT NULL CHECK (rate_cents >= 0),
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
  UNIQUE (payroll_item_id, position),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (organization_id, payroll_item_id) REFERENCES payroll_items(organization_id, id)
);
--> statement-breakpoint
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON payroll_item_lines FOR EACH ROW WHEN (NOT is_erasing()) EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CALL maintenance.apply_common_rules();
