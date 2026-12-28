-- Hasta cuándo se piensa usar un equipo en la obra a la que se asigna.
ALTER TABLE equipment_events ADD COLUMN until_on date CHECK (until_on >= occurred_on);
