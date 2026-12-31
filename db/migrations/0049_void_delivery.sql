-- Una entrega mal registrada se anula con motivo y sigue en el historial (CC-1206).
-- Las repetidas de antes no cambian: las reconoce la decisión de su material de más.
ALTER TABLE receptions
  ADD COLUMN voided_at timestamptz,
  ADD COLUMN voided_by text,
  ADD COLUMN void_reason text,
  ADD CHECK (num_nulls(voided_at, voided_by, void_reason) IN (0, 3));
