#!/usr/bin/env bash
# Runs inside the Android emulator job (after the emulator has booted).
set -euo pipefail
cd "$(dirname "$0")"
OUT="../../results/devices/${DEVICE_LABEL}"
mkdir -p "$OUT"
appium --address 127.0.0.1 --port 4723 --log "$OUT/appium.log" &
APPIUM=$!
for i in $(seq 1 30); do curl -fsS http://127.0.0.1:4723/status >/dev/null 2>&1 && break; sleep 2; done
LABEL="$DEVICE_LABEL" DIR="$OUT" ../lib/live-upload.sh &
LIVE=$!
# Screen recording for the dashboard replay. Android stops one recording after 3 minutes,
# so it records in parts. A failed recording never fails the run.
adb shell rm -rf /sdcard/gtexrec >/dev/null 2>&1 || true
adb shell mkdir -p /sdcard/gtexrec >/dev/null 2>&1 || true
(
  k=0
  while [ ! -f "$OUT/STOP" ] && [ $k -lt 40 ]; do
    adb shell screenrecord --time-limit 170 --bit-rate 2000000 "/sdcard/gtexrec/part-$(printf '%02d' $k).mp4" >/dev/null 2>&1 || sleep 2
    k=$((k + 1))
  done
) &
REC=$!
set +e
node run.mjs
CODE=$?
set -e
touch "$OUT/STOP"
adb shell pkill -INT screenrecord >/dev/null 2>&1 || true
wait $REC || true
sleep 2
adb pull /sdcard/gtexrec "$OUT/video" >/dev/null 2>&1 || true
wait $LIVE || true
kill $APPIUM || true
exit $CODE
