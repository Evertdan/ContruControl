-- Un equipo que ya no se usa se archiva y conserva su historial.
ALTER TABLE equipment ADD COLUMN archived_at timestamptz;
