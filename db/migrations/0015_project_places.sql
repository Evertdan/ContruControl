-- Cada obra es también un lugar de entrega, desde que se crea (CC-1103).
CREATE FUNCTION add_project_place() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO inventory_locations (id, organization_id, created_by, name, kind, project_id) VALUES (gen_random_uuid(), NEW.organization_id, NEW.created_by, NEW.name, 'project', NEW.id);
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER project_place AFTER INSERT ON projects FOR EACH ROW EXECUTE FUNCTION add_project_place();
--> statement-breakpoint
ALTER TABLE projects NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE inventory_locations NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO inventory_locations (id, organization_id, created_by, name, kind, project_id)
SELECT gen_random_uuid(), organization_id, created_by, name, 'project', id FROM projects ON CONFLICT (project_id) DO NOTHING;
--> statement-breakpoint
ALTER TABLE projects FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE inventory_locations FORCE ROW LEVEL SECURITY;
