-- El IVA que acompaña al costo de un material: una obra exenta lo paga, y una que cobra IVA no (CC-606).
-- Por unidad y con fracciones de centavo, para que 1,000 piezas de $1.55 sumen lo mismo que su compra.
-- Vacío: se registró antes de esta regla y no se sabe. Nadie lo adivina.
ALTER TABLE materials
  ADD COLUMN last_subtotal_cents numeric(20,6) CHECK (last_subtotal_cents >= 0),
  ADD COLUMN last_total_cents numeric(20,6) CHECK (last_total_cents >= 0),
  ADD CHECK (num_nonnulls(last_subtotal_cents, last_total_cents) <> 1 AND last_total_cents >= last_subtotal_cents);
--> statement-breakpoint
ALTER TABLE stock_movements
  ADD COLUMN subtotal_cents bigint CHECK (subtotal_cents >= 0),
  ADD COLUMN total_cents bigint CHECK (total_cents >= 0),
  ADD COLUMN is_tax_included boolean,
  ADD CHECK (num_nonnulls(subtotal_cents, total_cents) <> 1 AND total_cents >= subtotal_cents),
  ADD CHECK (is_tax_included IS NULL OR type = 'adjustment');
--> statement-breakpoint
-- El IVA que un pago de una entrega a bodega no recupera: es costo del material mientras el pago valga. Los pagos de antes no perdieron nada.
ALTER TABLE payable_payments
  ADD COLUMN lost_tax_cents bigint NOT NULL DEFAULT 0,
  ADD CHECK (lost_tax_cents >= 0 AND lost_tax_cents <= tax_cents);
