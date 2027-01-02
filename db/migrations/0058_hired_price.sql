-- Lo que cobra cada mes el plan contratado, con IVA, como lo dice el proveedor (CC-1004). Quien ya paga conserva su precio aunque cambie el
-- de los planes. Nulo: no hay un plan contratado, o todavía no se sabe; la revisión diaria lo completa.
ALTER TABLE subscriptions ADD COLUMN hired_total_cents bigint CHECK (hired_total_cents > 0);
