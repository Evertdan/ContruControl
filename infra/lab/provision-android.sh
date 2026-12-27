#!/usr/bin/env bash
# Prepares a clean Debian 13 virtual machine as an Android phone for manual and
# automatic tests. It needs nested virtualization. It can be run again.
# Usage: ssh root@"$ANDROID_HOST" APP_IP=<lab ip> bash -s < infra/lab/provision-android.sh
set -euo pipefail

: "${APP_IP:?Set APP_IP to the address of the test environment}"
[[ -e /dev/kvm ]] || { echo "This machine has no /dev/kvm: enable nested virtualization" >&2; exit 1; }

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -qy ca-certificates curl unzip dnsmasq openjdk-21-jre-headless \
  libgl1 libpulse0 libnss3 libx11-6 libxcursor1 libxi6 libxtst6 libxcomposite1 libasound2t64 libxkbfile1

# The phone opens the app by name, so screenshots never show an internal address.
cat >/etc/dnsmasq.d/contrucontrol.conf <<DNS
listen-address=127.0.0.1
bind-interfaces
address=/contrucontrol.test/$APP_IP
DNS
systemctl restart dnsmasq

id android >/dev/null 2>&1 || useradd -m -G kvm android
sdk=/opt/android-sdk
image='system-images;android-35;google_apis;x86_64'
if [[ ! -x $sdk/cmdline-tools/latest/bin/sdkmanager ]]; then
  repo=https://dl.google.com/android/repository
  zip=$(curl -fsS $repo/repository2-3.xml | grep -oE 'commandlinetools-linux-[0-9]+_latest\.zip' | sort -t- -k3 -n | tail -1)
  curl -fsS -o /tmp/tools.zip "$repo/$zip"
  mkdir -p $sdk/cmdline-tools
  unzip -q /tmp/tools.zip -d /tmp/tools
  mv /tmp/tools/cmdline-tools $sdk/cmdline-tools/latest
  rm -r /tmp/tools /tmp/tools.zip
  chown -R android: $sdk
fi

runuser -u android -- env SDK=$sdk IMAGE="$image" bash -s <<'USER'
set -euo pipefail
cd ~
bin=$SDK/cmdline-tools/latest/bin
yes 2>/dev/null | "$bin/sdkmanager" --licenses >/dev/null || true
"$bin/sdkmanager" --install platform-tools emulator "platforms;android-35" "$IMAGE" >/dev/null
[[ -d ~/.android/avd/telefono.avd ]] || echo no | "$bin/avdmanager" create avd -n telefono -k "$IMAGE" -d pixel_7
sed -i '/^hw.ramSize/d;/^hw.keyboard=/d;/^disk.dataPartition.size/d' ~/.android/avd/telefono.avd/config.ini
printf 'hw.ramSize=4096\nhw.keyboard=yes\ndisk.dataPartition.size=6G\n' >>~/.android/avd/telefono.avd/config.ini
USER

cat >/etc/systemd/system/android-phone.service <<UNIT
[Unit]
Description=Android phone for ContruControl tests
After=network-online.target dnsmasq.service
Wants=network-online.target

[Service]
User=android
Environment=ANDROID_HOME=$sdk ANDROID_SDK_ROOT=$sdk
ExecStart=$sdk/emulator/emulator -avd telefono -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics -gpu swiftshader_indirect -cores 4 -dns-server 127.0.0.1
Restart=on-failure

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable android-phone
systemctl restart android-phone

# Without </dev/null, adb would read the rest of this script as its own input.
adb() { runuser -u android -- "$sdk/platform-tools/adb" "$@" </dev/null; }
booted=false
for _ in $(seq 150); do
  [[ $(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r') != 1 ]] || { booted=true; break; }
  sleep 2
done
$booted || { echo "The phone did not start: journalctl -u android-phone" >&2; exit 1; }
# No system dialog may cover the app in the screenshots.
adb shell settings put global hide_error_dialogs 1
adb shell pm grant com.android.chrome android.permission.POST_NOTIFICATIONS
adb shell settings put global captive_portal_mode 0
adb shell settings put system screen_off_timeout 2147483647
adb shell cmd locale set-app-locales com.android.chrome --locales es-MX || true
# Only in this test phone: accept the local certificate and skip the first-run pages.
adb shell "echo 'chrome --disable-fre --no-first-run --no-default-browser-check --ignore-certificate-errors' > /data/local/tmp/chrome-command-line"
adb shell am set-debug-app --persistent com.android.chrome
echo "Android $(adb shell getprop ro.build.version.release | tr -d '\r') ready"
