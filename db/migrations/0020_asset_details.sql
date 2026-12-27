-- La clave con la que se identifica cada pieza, a cargo de quién está y cómo quedó después de cada cambio.
ALTER TABLE assets
  ADD COLUMN code text,
  ADD COLUMN responsible_employee_id uuid,
  ADD UNIQUE (organization_id, code),
  ADD FOREIGN KEY (organization_id, responsible_employee_id) REFERENCES employees(organization_id, id);
ALTER TABLE asset_events
  ADD COLUMN to_status text CHECK (to_status IN ('available','in_use','in_transit','rented','in_repair','retired'));
CREATE INDEX asset_events_by_asset ON asset_events (asset_id, created_at);
