-- Si un servicio fue preventivo o una reparación, y el siguiente que se pidió.
ALTER TABLE equipment_events ADD COLUMN service_type text CHECK (service_type IN ('preventive','repair'));
ALTER TABLE equipment_events ADD COLUMN next_meter numeric(12,2) CHECK (next_meter > meter_value);
