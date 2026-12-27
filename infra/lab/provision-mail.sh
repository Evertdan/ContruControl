#!/usr/bin/env bash
# Prepares a mailbox that keeps the emails of the test environment and delivers none.
# Run as root on a host prepared with provision.sh. Safe to run again.
# It listens only inside the host: read it through SSH at port 8025.
set -euo pipefail

version=v1.35.1
sha256=f4c0d62fcb32faa9747037990dc7667a255224055c9ed482511448fd85e94e20
env_file=/etc/contrucontrol/env

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL -o "$work/mailpit.tar.gz" "https://github.com/axllent/mailpit/releases/download/$version/mailpit-linux-amd64.tar.gz"
echo "$sha256  $work/mailpit.tar.gz" | sha256sum -c --quiet
tar -xzf "$work/mailpit.tar.gz" -C "$work" mailpit
install -m 755 "$work/mailpit" /usr/local/bin/mailpit

cat >/etc/systemd/system/contrucontrol-mail.service <<'UNIT'
[Unit]
Description=ContruControl test mailbox

[Service]
ExecStart=/usr/local/bin/mailpit --smtp 127.0.0.1:1025 --listen 127.0.0.1:8025 --max 500 --disable-version-check
DynamicUser=true
ProtectSystem=strict
ProtectHome=true
NoNewPrivileges=true
Restart=on-failure

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable -q contrucontrol-mail
systemctl restart contrucontrol-mail
timeout 20 bash -c 'until curl -fs -o /dev/null http://127.0.0.1:8025/api/v1/info; do sleep 0.5; done'

grep -q '^SMTP_URL=.' "$env_file" || echo 'SMTP_URL=smtp://127.0.0.1:1025' >>"$env_file"
grep -q '^MAIL_FROM=.' "$env_file" || echo 'MAIL_FROM="ContruControl <avisos@contrucontrol.test>"' >>"$env_file"
echo "Buzón listo. La app lo usa desde el siguiente despliegue."
