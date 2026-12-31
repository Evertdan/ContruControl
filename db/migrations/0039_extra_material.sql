-- Lo que llegó de más en cada renglón y qué se decidió con ello (CC-1201).
ALTER TABLE reception_items
  ADD COLUMN excess_quantity numeric(14,4) NOT NULL DEFAULT 0 CHECK (excess_quantity >= 0),
  ADD COLUMN excess_decision text CHECK (excess_decision IN ('duplicate','arrived','returned')),
  ADD COLUMN excess_decision_id uuid,
  ADD COLUMN excess_decided_by text,
  ADD COLUMN excess_decided_at timestamptz,
  ADD CHECK (excess_quantity <= ok_quantity),
  ADD CHECK (num_nulls(excess_decision, excess_decision_id, excess_decided_by, excess_decided_at) IN (0, 4)),
  ADD CHECK (excess_decision IS NULL OR excess_quantity > 0);
--> statement-breakpoint
CREATE UNIQUE INDEX reception_items_excess_decision ON reception_items (organization_id, excess_decision_id);
--> statement-breakpoint
-- Lo que ya estaba por revisar: lo que pasa de lo pedido, en el orden en que se registró.
ALTER TABLE reception_items NO FORCE ROW LEVEL SECURITY;
ALTER TABLE receptions NO FORCE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_items NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
UPDATE reception_items i SET excess_quantity = least(i.ok_quantity, n.over)
FROM (
  SELECT x.id, r.needs_review, sum(x.ok_quantity) OVER (PARTITION BY x.order_item_id ORDER BY x.created_at, x.id) - o.quantity AS over
  FROM reception_items x JOIN receptions r ON r.id = x.reception_id JOIN purchase_order_items o ON o.id = x.order_item_id
) n
WHERE n.id = i.id AND n.needs_review AND n.over > 0 AND i.ok_quantity > 0;
--> statement-breakpoint
ALTER TABLE reception_items FORCE ROW LEVEL SECURITY;
ALTER TABLE receptions FORCE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_items FORCE ROW LEVEL SECURITY;