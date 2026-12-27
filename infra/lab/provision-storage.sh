#!/usr/bin/env bash
# Adds a private file storage compatible with S3 to a host prepared with provision.sh, with
# versions so a replaced or deleted file can be recovered. Run as root. Safe to run again.
set -euo pipefail

ENV_FILE=/etc/contrucontrol/env
VERSION=1.12.0
SHA256=de6ed467d5e2014d517be50025cfe5510501b3d13002bffb39b6eaf7f608388e
BUCKET=contrucontrol-files
HOST=contrucontrol.test
DATA=/var/lib/contrucontrol-storage

if [[ $(dpkg-query -Wf '${Version}' versitygw 2>/dev/null) != "$VERSION"* ]]; then
  package=$(mktemp --suffix=.deb)
  trap 'rm -f "$package"' EXIT
  curl -fsSL -o "$package" "https://github.com/versity/versitygw/releases/download/v$VERSION/versitygw_${VERSION}_linux_amd64.deb"
  echo "$SHA256  $package" | sha256sum -c --quiet
  dpkg -i "$package" >/dev/null
fi

id contrucontrol-storage &>/dev/null || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin contrucontrol-storage
install -d -m 700 -o contrucontrol-storage -g contrucontrol-storage "$DATA" "$DATA/files" "$DATA/versions"

# The app trusts the certificate that Caddy issues, and reaches the storage by the same address as the phones.
grep -qF " $HOST" /etc/hosts || echo "127.0.0.1 $HOST" >>/etc/hosts
install -m 644 /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt /etc/contrucontrol/ca.crt
if ! grep -q '^STORAGE_SECRET_KEY=' "$ENV_FILE"; then
  cat >>"$ENV_FILE" <<ENV
STORAGE_ENDPOINT=https://$HOST
STORAGE_BUCKET=$BUCKET
STORAGE_ACCESS_KEY=contrucontrol
STORAGE_SECRET_KEY=$(openssl rand -hex 24)
NODE_EXTRA_CA_CERTS=/etc/contrucontrol/ca.crt
ENV
fi
secret=$(sed -n 's/^STORAGE_SECRET_KEY=//p' "$ENV_FILE")
(umask 077; printf 'ROOT_ACCESS_KEY=contrucontrol\nROOT_SECRET_KEY=%s\n' "$secret" >/etc/contrucontrol/storage.env)

cat >/etc/systemd/system/contrucontrol-storage.service <<UNIT
[Unit]
Description=ContruControl private files (test)
After=network-online.target

[Service]
User=contrucontrol-storage
EnvironmentFile=/etc/contrucontrol/storage.env
ExecStart=/usr/bin/versitygw --port 127.0.0.1:7070 posix --versioning-dir $DATA/versions --dir-perms 0700 --file-perms 0600 --fsync $DATA/files
Restart=on-failure
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable -q contrucontrol-storage
systemctl restart contrucontrol-storage

install -d -m 755 /etc/caddy/contrucontrol.d
# The files share the address of the app, so nothing inside them may run.
cat >/etc/caddy/contrucontrol.d/storage.caddy <<CADDY
@files path /$BUCKET/* /$BUCKET-uploads/*
handle @files {
	header Content-Security-Policy "default-src 'none'; sandbox"
	header X-Content-Type-Options nosniff
	reverse_proxy 127.0.0.1:7070
}
CADDY
grep -q 'contrucontrol.d' /etc/caddy/Caddyfile || { echo "Run provision.sh again first: Caddy does not read the storage address" >&2; exit 1; }
systemctl reload caddy

s3() { curl -s --retry 10 --retry-connrefused --retry-delay 1 -o /dev/null -w '%{http_code}' --aws-sigv4 aws:amz:us-east-1:s3 -K <(printf 'user = "contrucontrol:%s"\n' "$secret") "$@"; }
for name in "$BUCKET" "$BUCKET-uploads"; do
  code=$(s3 -I "http://127.0.0.1:7070/$name")
  [[ $code == 200 ]] || code=$(s3 -X PUT "http://127.0.0.1:7070/$name")
  [[ $code == 200 ]] || { echo "The bucket $name was not created: $code" >&2; exit 1; }
done
# Uploads that nobody finished: the phone asks for another address after a day.
echo "e $DATA/files/$BUCKET-uploads - - - 1d" >/etc/tmpfiles.d/contrucontrol-uploads.conf
code=$(s3 -X PUT "http://127.0.0.1:7070/$BUCKET?versioning=" -d '<VersioningConfiguration><Status>Enabled</Status></VersioningConfiguration>')
[[ $code == 200 ]] || { echo "Versions were not enabled: $code" >&2; exit 1; }
# The same address that the app and the phones use.
code=$(s3 --cacert /etc/contrucontrol/ca.crt "https://$HOST/$BUCKET/?list-type=2&max-keys=1")
[[ $code == 200 ]] || { echo "The storage does not answer at its public address: $code" >&2; exit 1; }
[[ -L /srv/contrucontrol/current ]] && systemctl restart contrucontrol
echo "ready: private files with versions"
