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
set +e
node run.mjs
CODE=$?
set -e
touch "$OUT/STOP"
wait $LIVE || true
kill $APPIUM || true
exit $CODE
