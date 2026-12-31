-- Lo que se presta: la parte de un adelanto que pasa de lo ganado al entregarlo. Se decide una vez y no cambia después (CC-807).
-- NULL: de antes de 2027, se descuenta completo como hasta hoy.
ALTER TABLE salary_advances ADD COLUMN loan_cents bigint CHECK (loan_cents BETWEEN 0 AND amount_cents);
