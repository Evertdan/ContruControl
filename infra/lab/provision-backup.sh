#!/usr/bin/env bash
# Adds continuous backup to a host prepared with provision.sh. Run as root. Safe to run again.
# A full copy every day, kept 30 days, plus the changes at least every 15 minutes: that is
# the most that can be lost. The copies live on the same host until a remote storage is chosen.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive LC_ALL=C.UTF-8

apt-get -qq update
apt-get -qq install -y pgbackrest jq >/dev/null

install -d -m 750 -o postgres -g postgres /var/lib/pgbackrest
cat >/etc/pgbackrest.conf <<'CONF'
[global]
repo1-path=/var/lib/pgbackrest
repo1-retention-full-type=time
repo1-retention-full=30
repo1-bundle=y
compress-type=zst
start-fast=y
log-level-console=warn

[contrucontrol]
pg1-path=/var/lib/postgresql/16/main
CONF

cat >/etc/postgresql/16/main/conf.d/backup.conf <<'CONF'
archive_mode = on
archive_command = 'pgbackrest --stanza=contrucontrol archive-push %p'
archive_timeout = 900
CONF
if [[ $(runuser -u postgres -- psql -qAtc 'show archive_mode') != on ]]; then
  systemctl restart postgresql@16-main
else
  runuser -u postgres -- psql -qAtc 'select pg_reload_conf()' >/dev/null
fi

cat >/usr/local/bin/contrucontrol-backup-age <<'SCRIPT'
#!/usr/bin/env bash
# Fails when the newest valid copy is older than 26 hours, the changes stopped being saved,
# or the disk is almost full: without space, the live database would stop too.
set -euo pipefail
newest=$(pgbackrest --stanza=contrucontrol info --output=json |
  jq '[.[0].backup[]? | select(.error != true) | .timestamp.stop] | max // 0')
if ((newest == 0)); then
  echo 'No hay ninguna copia válida.' >&2
  exit 1
fi
hours=$((($(date +%s) - newest) / 3600))
if ((hours >= ${MAX_HOURS:-26})); then
  echo "La copia más reciente tiene $hours horas." >&2
  exit 1
fi
used=$(df --output=pcent /var/lib/pgbackrest | tr -dc 0-9)
if ((used >= 85)); then
  echo "El disco de los respaldos está al $used %." >&2
  exit 1
fi
pgbackrest --stanza=contrucontrol check
echo "Copia de hace $hours horas; los cambios se están guardando."
SCRIPT
chmod 755 /usr/local/bin/contrucontrol-backup-age

unit() { # name, description, command, schedule
  cat >"/etc/systemd/system/$1.service" <<UNIT
[Unit]
Description=$2
After=postgresql.service

[Service]
Type=oneshot
User=postgres
ExecStart=$3
UNIT
  cat >"/etc/systemd/system/$1.timer" <<UNIT
[Unit]
Description=$2

[Timer]
OnCalendar=$4
Persistent=true

[Install]
WantedBy=timers.target
UNIT
}
unit contrucontrol-backup 'ContruControl daily backup' '/usr/bin/pgbackrest --stanza=contrucontrol --type=full backup' '*-*-* 09:00:00 UTC'
unit contrucontrol-backup-age 'ContruControl backup age check' /usr/local/bin/contrucontrol-backup-age hourly

runuser -u postgres -- pgbackrest --stanza=contrucontrol stanza-create
systemctl daemon-reload
# The first copy goes before the age check, which would fail without one.
systemctl start contrucontrol-backup.service
systemctl enable -q --now contrucontrol-backup.timer contrucontrol-backup-age.timer
systemctl start contrucontrol-backup-age.service
runuser -u postgres -- pgbackrest --stanza=contrucontrol info
