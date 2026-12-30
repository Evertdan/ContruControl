-- La partida de la que sale un traslado, y si la existencia inicial de una obra ya estaba en sus gastos (CC-1202).
ALTER TABLE stock_movements
  ADD COLUMN from_budget_category_id uuid,
  ADD COLUMN is_in_costs boolean,
  ADD CHECK (from_budget_category_id IS NULL OR type = 'transfer'),
  ADD CHECK (is_in_costs IS NULL OR type = 'adjustment'),
  ADD FOREIGN KEY (organization_id, from_budget_category_id) REFERENCES budget_categories(organization_id, id);
--> statement-breakpoint
-- Los teléfonos bajan otra vez sus materiales, ahora con la partida donde se cargaron.
ALTER TABLE materials NO FORCE ROW LEVEL SECURITY;
ALTER TABLE change_log NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO change_log (organization_id, entity_type, entity_id, operation) SELECT organization_id, 'material', id, 'upsert' FROM materials;
--> statement-breakpoint
ALTER TABLE materials FORCE ROW LEVEL SECURITY;
ALTER TABLE change_log FORCE ROW LEVEL SECURITY;
