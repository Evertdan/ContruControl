-- Una cotización y su obra pueden ser exentas de IVA. Exenta no es 0 %: es un tipo aparte. Lo guardado antes es General (CC-905).
ALTER TABLE quotes
  ADD COLUMN tax_kind text NOT NULL DEFAULT 'general' CHECK (tax_kind IN ('general','exempt')),
  ADD COLUMN material_share numeric(9,6) CHECK (material_share BETWEEN 0 AND 1),
  ADD COLUMN material_tax_rate numeric(9,6) CHECK (material_tax_rate >= 0),
  ADD CHECK (tax_kind = 'general' OR tax_rate = 0),
  ADD CHECK (num_nonnulls(material_share, material_tax_rate) = CASE tax_kind WHEN 'exempt' THEN 2 ELSE 0 END);
--> statement-breakpoint
ALTER TABLE projects
  ADD COLUMN tax_kind text NOT NULL DEFAULT 'general' CHECK (tax_kind IN ('general','exempt')),
  ADD CHECK (tax_kind = 'general' OR tax_rate = 0);
