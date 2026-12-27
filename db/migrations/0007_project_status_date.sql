-- Una obra detenida acepta gastos y capturas sin red anteriores al cambio de estado (CC-503).
ALTER TABLE projects ADD COLUMN status_changed_at timestamptz;
