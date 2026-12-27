#!/usr/bin/env bash
# Prepares a clean Debian 13 host as the ContruControl test environment.
# Run as root on the target host. Safe to run again.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive LC_ALL=C.UTF-8

ENV_FILE=/etc/contrucontrol/env
IP=$(hostname -I | awk '{print $1}')

apt-get -qq update
apt-get -qq install -y ca-certificates curl gnupg rsync caddy unattended-upgrades >/dev/null

install -d -m 755 /etc/apt/keyrings
curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc | gpg --dearmor --yes -o /etc/apt/keyrings/pgdg.gpg
echo "deb [signed-by=/etc/apt/keyrings/pgdg.gpg] https://apt.postgresql.org/pub/repos/apt trixie-pgdg main" >/etc/apt/sources.list.d/pgdg.list
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" >/etc/apt/sources.list.d/nodesource.list
apt-get -qq update
apt-get -qq install -y postgresql-16 nodejs >/dev/null

id contrucontrol &>/dev/null || useradd --system --create-home --home-dir /srv/contrucontrol --shell /bin/bash contrucontrol
install -d -o contrucontrol -g contrucontrol /srv/contrucontrol/releases
install -d -m 750 -g contrucontrol /etc/contrucontrol

if [[ ! -f $ENV_FILE ]]; then
  admin_pw=$(openssl rand -hex 24)
  app_pw=$(openssl rand -hex 24)
  # The app role owns nothing and cannot bypass row-level security.
  runuser -u postgres -- psql -qv ON_ERROR_STOP=1 <<SQL
CREATE ROLE cc_admin LOGIN PASSWORD '$admin_pw' NOSUPERUSER NOBYPASSRLS;
CREATE ROLE cc_app LOGIN PASSWORD '$app_pw' NOSUPERUSER NOBYPASSRLS;
CREATE DATABASE contrucontrol OWNER cc_admin;
CREATE DATABASE contrucontrol_integration OWNER cc_admin;
SQL
  for db in contrucontrol contrucontrol_integration; do
    runuser -u postgres -- psql -qv ON_ERROR_STOP=1 -d "$db" <<SQL
REVOKE ALL ON DATABASE $db FROM PUBLIC;
GRANT CONNECT ON DATABASE $db TO cc_app;
GRANT USAGE ON SCHEMA public TO cc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE cc_admin IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cc_app;
ALTER DEFAULT PRIVILEGES FOR ROLE cc_admin IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cc_app;
SQL
  done
  umask 027
  cat >"$ENV_FILE" <<ENV
NODE_ENV=production
HOSTNAME=127.0.0.1
PORT=3000
APP_URL=https://$IP
DATABASE_URL=postgresql://cc_app:$app_pw@127.0.0.1:5432/contrucontrol
DATABASE_ADMIN_URL=postgresql://cc_admin:$admin_pw@127.0.0.1:5432/contrucontrol
INTEGRATION_DATABASE_URL=postgresql://cc_app:$app_pw@127.0.0.1:5432/contrucontrol_integration
INTEGRATION_DATABASE_ADMIN_URL=postgresql://cc_admin:$admin_pw@127.0.0.1:5432/contrucontrol_integration
ENV
  chgrp contrucontrol "$ENV_FILE"
fi
# This host is for tests: every deployment loads the fictional company.
grep -q '^DEMO_DATA=' "$ENV_FILE" || echo 'DEMO_DATA=yes' >>"$ENV_FILE"

cat >/etc/systemd/system/contrucontrol.service <<'UNIT'
[Unit]
Description=ContruControl (test)
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
User=contrucontrol
WorkingDirectory=/srv/contrucontrol/current
EnvironmentFile=/etc/contrucontrol/env
ExecStart=/usr/bin/npm run start
Restart=on-failure
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
UNIT

# Service workers need HTTPS, so Caddy issues a certificate from its own local CA.
install -d -m 755 /etc/caddy/contrucontrol.d
cat >/etc/caddy/Caddyfile <<CADDY
{
	default_sni $IP
}
https://$IP, https://contrucontrol.test {
	tls internal
	header X-Robots-Tag noindex
	import /etc/caddy/contrucontrol.d/*.caddy
	handle {
		reverse_proxy 127.0.0.1:3000
	}
}
CADDY

systemctl daemon-reload
systemctl enable -q contrucontrol postgresql caddy
systemctl restart caddy
echo "ready: https://$IP | node $(node --version) | $(psql --version)"
