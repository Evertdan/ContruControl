-- La lista dice si el día fue festivo (CC-807). Sin trabajar se paga el día; trabajado, el día más el doble. Solo cuenta desde 2027.
ALTER TABLE attendance
  ADD COLUMN is_holiday boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT attendance_holiday_by_law CHECK (NOT is_holiday OR work_date >= '2027-01-01');
--> statement-breakpoint
-- El doble de lo trabajado en un festivo. En un día que ya había pagado otro recibo, day_cents es el festivo que se quedó sin pagar.
ALTER TABLE payroll_item_days ADD COLUMN holiday_cents bigint NOT NULL DEFAULT 0 CHECK (holiday_cents >= 0);
