-- Qué muestra una foto: descripción, lugar y partida (CC-706).
ALTER TABLE file_links
  ADD COLUMN description text,
  ADD COLUMN place text,
  ADD COLUMN budget_category_id uuid,
  ADD FOREIGN KEY (organization_id, budget_category_id) REFERENCES budget_categories(organization_id, id);
--> statement-breakpoint
CREATE INDEX file_links_entity ON file_links (organization_id, entity_type, entity_id);
