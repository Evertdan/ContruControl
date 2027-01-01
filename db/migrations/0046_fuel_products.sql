-- Combustible comprado con un pedido: en efectivo, su IVA nunca se recupera (CC-606).
-- Los productos de antes no son combustible hasta que alguien los marque.
ALTER TABLE products
  ADD COLUMN is_fuel boolean NOT NULL DEFAULT false;
--> statement-breakpoint
-- La parte del IVA de cada pago que es del combustible, y qué renglones de la entrega lo eran ese día.
-- Se guarda con cualquier forma de pago: así las partes suman lo exacto, y cambiar la marca después no cambia lo pagado.
ALTER TABLE payable_payments
  ADD COLUMN fuel_tax_cents bigint NOT NULL DEFAULT 0,
  ADD COLUMN fuel_lines uuid[] NOT NULL DEFAULT '{}',
  ADD CHECK (fuel_tax_cents >= 0 AND fuel_tax_cents <= tax_cents);
