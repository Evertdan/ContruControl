-- Quién envió el pedido, qué día y quién debe autorizarlo. Se decide al enviar (CC-1104).
ALTER TABLE purchase_orders ADD COLUMN required_approver text CHECK (required_approver IN ('manager', 'admin'));
--> statement-breakpoint
ALTER TABLE purchase_orders ADD COLUMN submitted_by text;
--> statement-breakpoint
ALTER TABLE purchase_orders ADD COLUMN submitted_on date;
--> statement-breakpoint
ALTER TABLE purchase_orders ADD COLUMN decided_by text;
