-- Quién autoriza un gasto se decide al guardarlo: cambiar los límites no reevalúa los anteriores (CC-601).
ALTER TABLE transactions ADD COLUMN required_approver text CHECK (required_approver IN ('manager','admin'));
--> statement-breakpoint
CREATE INDEX transactions_by_author ON transactions (organization_id, created_by, occurred_on);
