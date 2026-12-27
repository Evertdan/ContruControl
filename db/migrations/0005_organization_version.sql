-- Editar la empresa también detecta si alguien la cambió antes (guía 05).
ALTER TABLE organizations ADD COLUMN version integer NOT NULL DEFAULT 1;
CREATE TRIGGER touch BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION touch_row();
