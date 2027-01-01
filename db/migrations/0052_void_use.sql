-- Un uso mal registrado se anula con motivo y sigue en el historial (CC-1304).
ALTER TABLE equipment_events
  ADD COLUMN voided_at timestamptz,
  ADD COLUMN voided_by text,
  ADD COLUMN void_reason text,
  ADD CHECK (num_nulls(voided_at, voided_by, void_reason) IN (0, 3)),
  ADD CHECK (voided_at IS NULL OR type = 'usage');
