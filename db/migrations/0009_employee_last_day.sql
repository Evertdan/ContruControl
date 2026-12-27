-- El último día trabajado se guarda al dar de baja: hasta ahí se le pasa lista y se le paga (CC-701).
ALTER TABLE employees ADD COLUMN terminated_on date;
--> statement-breakpoint
ALTER TABLE employees ADD CHECK ((status = 'terminated') = (terminated_on IS NOT NULL));
