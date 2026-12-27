-- La partida donde se usó o a la que se cargó el material, y lo que se contó en un ajuste.
ALTER TABLE stock_movements
  ADD COLUMN budget_category_id uuid,
  ADD COLUMN counted_quantity numeric(14,4) CHECK (counted_quantity >= 0),
  ADD CHECK (counted_quantity IS NULL OR type = 'adjustment'),
  ADD FOREIGN KEY (organization_id, budget_category_id) REFERENCES budget_categories(organization_id, id);
