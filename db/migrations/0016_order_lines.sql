-- El pedido guarda su tasa de IVA, y sus renglones, el orden en que se capturaron (CC-1103).
ALTER TABLE purchase_orders ADD COLUMN tax_rate numeric(9,6) NOT NULL DEFAULT 0.16 CHECK (tax_rate BETWEEN 0 AND 1);
--> statement-breakpoint
ALTER TABLE purchase_order_items ADD COLUMN position integer NOT NULL DEFAULT 0;
