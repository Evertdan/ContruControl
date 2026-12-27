#!/usr/bin/env bash
# Checks the alerts of guide 12 and the availability every minute. Run as root on a host
# prepared with provision.sh and provision-backup.sh, after deploying. Safe to run again.
set -euo pipefail

install -d -m 750 -o contrucontrol -g contrucontrol /var/lib/contrucontrol

cat >/usr/local/bin/contrucontrol-watch <<'SCRIPT'
#!/usr/bin/env bash
set -euo pipefail
cd "$(readlink -f /srv/contrucontrol/current)"
BACKUP_FAILED=0
if systemctl is-failed -q contrucontrol-backup-age.service; then BACKUP_FAILED=1; fi
APP_VERSION=$(basename "$PWD")
export BACKUP_FAILED APP_VERSION
journalctl -u contrucontrol --since '-61min' --no-pager -o cat | node scripts/watch.mjs /var/lib/contrucontrol
SCRIPT
chmod 755 /usr/local/bin/contrucontrol-watch

cat >/etc/systemd/system/contrucontrol-watch.service <<'UNIT'
[Unit]
Description=ContruControl alerts and availability

[Service]
Type=oneshot
User=contrucontrol
SupplementaryGroups=systemd-journal
EnvironmentFile=/etc/contrucontrol/env
ExecStart=/usr/local/bin/contrucontrol-watch
TimeoutStartSec=50
NoNewPrivileges=true
UNIT
cat >/etc/systemd/system/contrucontrol-watch.timer <<'UNIT'
[Unit]
Description=ContruControl alerts and availability

[Timer]
OnCalendar=minutely
AccuracySec=1s

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable -q --now contrucontrol-watch.timer
systemctl start contrucontrol-watch.service
journalctl -u contrucontrol-watch -n 3 --no-pager -o cat
