-- La salud es un dato sensible: «No disponible» reemplaza a «enfermo» y «lesionado» (CC-702).
ALTER TABLE employees DROP CONSTRAINT employees_status_check;
--> statement-breakpoint
-- La política por empresa también limita al dueño de la tabla: sin esto no corregiría a nadie.
ALTER TABLE employees NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
UPDATE employees SET status = 'unavailable' WHERE status IN ('sick','injured');
--> statement-breakpoint
ALTER TABLE employees FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE employees ADD CONSTRAINT employees_status_check CHECK (status IN ('active','resting','unavailable','terminated'));
