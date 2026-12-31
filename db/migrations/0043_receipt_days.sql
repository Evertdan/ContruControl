-- Lo que un recibo pagó por cada día con las reglas de la ley (CC-807). Así, una lista tardía que sube al triple horas ya
-- pagadas al doble deja una diferencia, que se paga una vez. Los días pagados antes no tienen y nunca dejan diferencia.
CREATE TABLE payroll_item_days (LIKE maintenance.base INCLUDING ALL,
  payroll_item_id uuid NOT NULL,
  attendance_id uuid NOT NULL,
  day_cents bigint NOT NULL CHECK (day_cents >= 0),
  rest_cents bigint NOT NULL CHECK (rest_cents >= 0),
  double_cents bigint NOT NULL CHECK (double_cents >= 0),
  triple_cents bigint NOT NULL CHECK (triple_cents >= 0),
  -- De horas extra que ya había pagado otro recibo.
  difference_cents bigint NOT NULL CHECK (difference_cents >= 0),
  UNIQUE (payroll_item_id, attendance_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  FOREIGN KEY (organization_id, payroll_item_id) REFERENCES payroll_items(organization_id, id),
  FOREIGN KEY (organization_id, attendance_id) REFERENCES attendance(organization_id, id)
);
CREATE INDEX payroll_item_days_of_attendance ON payroll_item_days (attendance_id);
--> statement-breakpoint
CREATE TRIGGER no_change BEFORE UPDATE OR DELETE ON payroll_item_days FOR EACH ROW WHEN (NOT is_erasing()) EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CALL maintenance.apply_common_rules();
--> statement-breakpoint
-- Una diferencia dice qué día corrige y, si ese día es de otra obra que la del periodo, solo eso: quien lo lee puede no verla.
ALTER TABLE payroll_item_lines
  ADD COLUMN work_date date,
  ADD COLUMN is_other_project boolean NOT NULL DEFAULT false;