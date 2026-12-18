#!/usr/bin/env bash
# Runs inside the Android emulator job (after the emulator has booted).
set -euo pipefail
cd "$(dirname "$0")"
OUT="../../results/devices/${DEVICE_LABEL}"
mkdir -p "$OUT"
appium --address 127.0.0.1 --port 4723 --log "$OUT/appium.log" &
APPIUM=$!
for i in $(seq 1 30); do curl -fsS http://127.0.0.1:4723/status >/dev/null 2>&1 && break; sleep 2; done
# Screens for the dashboard come from adb, not Appium: an Appium screenshot on the emulator takes
# several seconds and queues in front of the test's own taps. The video is Appium's (run.mjs).
(
  i=0
  while [ ! -f "$OUT/STOP" ]; do
    F="$OUT/live-$(printf '%05d' $i).png"
    adb exec-out screencap -p > "$F.part" 2>/dev/null && mv "$F.part" "$F" || rm -f "$F.part"
    i=$((i + 1))
    sleep "${SHOT_EVERY:-1}"
  done
) &
SHOTS=$!
LABEL="$DEVICE_LABEL" DIR="$OUT" ../lib/live-upload.sh &
LIVE=$!
# Hide system "isn't responding" pop-ups from the slow emulator (they cover the app being tested).
adb shell settings put global hide_error_dialogs 1 >/dev/null 2>&1 || true
set +e
node run.mjs
CODE=$?
set -e
touch "$OUT/STOP"
wait $SHOTS || true
wait $LIVE || true
kill $APPIUM || true
exit $CODE
