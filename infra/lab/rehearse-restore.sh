#!/usr/bin/env bash
# Restores the database to a moment in the past, next to the live one, and compares both.
# The live database keeps working. Prints how long it took, to compare with the 4 hour goal.
# Usage: LAB_HOST=<ip> infra/lab/rehearse-restore.sh
set -euo pipefail
: "${LAB_HOST:?Set LAB_HOST to the test host address}"

ssh -i "${LAB_SSH_KEY:-$HOME/.ssh/contrucontrol_lab}" -o IdentitiesOnly=yes -o IdentityAgent=none "root@$LAB_HOST" \
  'cd / && runuser -u postgres -- bash -s' <<'REMOTE'
set -euo pipefail
bin=/usr/lib/postgresql/16/bin
copy=/var/lib/postgresql/16/rehearsal
live() { psql -qAtX -v ON_ERROR_STOP=1 "$@"; }
restored() { psql -qAtX -v ON_ERROR_STOP=1 -h /tmp -p 5433 "$@"; }
clean() {
  # After a power cut the file stays without its process, so a failed stop is fine.
  if [[ -f $copy/postmaster.pid ]]; then "$bin/pg_ctl" -D "$copy" -m immediate stop >/dev/null 2>&1 || true; fi
  rm -rf "$copy"
  live -c 'drop database if exists restore_rehearsal' 2>/dev/null
}
trap clean EXIT
clean

# One row before the moment to recover, and one after it that must not come back.
live -c 'create database restore_rehearsal'
live -d restore_rehearsal -c "create table marks (name text); insert into marks values ('before')"
moment=$(live -c 'select clock_timestamp()')
sleep 1
live -d restore_rehearsal -c "insert into marks values ('after')"
tables="select count(*) from information_schema.tables where table_schema = 'public'"
migrations='select max(id) from drizzle.__drizzle_migrations'
expected="$(live -d contrucontrol -c "$tables") $(live -d contrucontrol -c "$migrations")"
pgbackrest --stanza=contrucontrol check

started=$SECONDS
mkdir -m 700 "$copy"
pgbackrest --stanza=contrucontrol --pg1-path="$copy" --type=time --target="$moment" --target-action=promote --archive-mode=off restore
"$bin/pg_ctl" -D "$copy" -w -t 600 -l /tmp/restore-rehearsal.log start -o "-p 5433 -k /tmp \
  -c config_file=/etc/postgresql/16/main/postgresql.conf -c data_directory=$copy -c external_pid_file=" >/dev/null
while [[ $(restored -c 'select pg_is_in_recovery()') != f ]]; do
  if ((SECONDS - started > 14400)); then
    echo 'La restauración no terminó en 4 horas.' >&2
    exit 1
  fi
  sleep 1
done
marks=$(restored -d restore_rehearsal -c 'select name from marks')
found="$(restored -d contrucontrol -c "$tables") $(restored -d contrucontrol -c "$migrations")"
if [[ $marks != before || $found != "$expected" ]]; then
  echo "La restauración no coincide: marcas '$marks', tablas y migraciones $found; se esperaban $expected." >&2
  exit 1
fi
echo "Restaurado a $moment en $((SECONDS - started)) s: ${found% *} tablas y ${found#* } migraciones, sin los cambios posteriores."
REMOTE
