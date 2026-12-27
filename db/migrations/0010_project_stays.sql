-- Cada estancia en una obra es un registro: volver no borra los días pendientes de la anterior (CC-702).
ALTER TABLE employee_projects DROP CONSTRAINT employee_projects_employee_id_project_id_key;
--> statement-breakpoint
CREATE UNIQUE INDEX employee_projects_one_stay ON employee_projects (employee_id, project_id) WHERE removed_at IS NULL;
--> statement-breakpoint
-- La política por empresa también limita al dueño de las tablas: sin esto no corregiría a nadie.
ALTER TABLE employees NO FORCE ROW LEVEL SECURITY;
ALTER TABLE employee_projects NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
UPDATE employee_projects s SET removed_at = ((e.terminated_on + 1)::timestamp AT TIME ZONE o.timezone) - interval '1 second'
FROM employees e JOIN organizations o ON o.id = e.organization_id
WHERE e.id = s.employee_id AND e.terminated_on IS NOT NULL AND s.removed_at IS NULL;
--> statement-breakpoint
ALTER TABLE employees FORCE ROW LEVEL SECURITY;
ALTER TABLE employee_projects FORCE ROW LEVEL SECURITY;
