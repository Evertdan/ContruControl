-- La actividad se lee de lo más reciente a lo más antiguo (CC-305).
CREATE INDEX audit_log_latest ON audit_log (organization_id, created_at DESC, id DESC);
