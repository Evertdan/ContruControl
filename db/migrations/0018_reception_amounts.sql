-- Lo que se debe por cada renglón recibido, sin IVA. El renglón que completa la cantidad se lleva la diferencia.
ALTER TABLE reception_items ADD COLUMN total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0);
