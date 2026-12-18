#!/usr/bin/env bash
# Real iPhone Simulator run on a macOS runner: opens the test web app in Safari, records video and
# takes a screenshot every few seconds for the dashboard grid. The scripted taps run in Playwright
# WebKit with the iPhone profile (devices/web, project iphone-safari), because GitHub's macOS
# runners can't drive Safari inside the Simulator by script without a paid Apple developer setup.
set -euo pipefail
WEB_URL="${WEB_URL:?WEB_URL is needed}"
LABEL="${DEVICE_LABEL:-iphone-0}"
SECONDS_TO_RUN="${RUN_SECONDS:-120}"
EVERY="${SHOT_EVERY:-5}"
OUT="$(pwd)/../../results/devices/${LABEL}"
mkdir -p "$OUT"

DEVICE_NAME="${IPHONE_MODEL:-iPhone 15}"
UDID="$(xcrun simctl list devices available | grep -m1 "${DEVICE_NAME} (" | sed -E 's/.*\(([0-9A-F-]{36})\).*/\1/')"
if [ -z "$UDID" ]; then echo "No simulator named ${DEVICE_NAME}"; xcrun simctl list devices available; exit 1; fi
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b

xcrun simctl io "$UDID" recordVideo --codec=h264 "$OUT/video.mp4" &
REC=$!
xcrun simctl openurl "$UDID" "$WEB_URL"

i=0
end=$((SECONDS + SECONDS_TO_RUN))
while [ $SECONDS -lt $end ]; do
  xcrun simctl io "$UDID" screenshot "$OUT/live-$(printf '%04d' $i).png" >/dev/null 2>&1 || true
  i=$((i + 1))
  sleep "$EVERY"
done

kill -INT "$REC" || true
wait "$REC" || true
CRASHES="$(find ~/Library/Logs/DiagnosticReports -name 'MobileSafari*' -newer "$OUT/live-0000.png" 2>/dev/null | wc -l | tr -d ' ')"
printf '{"device":"%s","model":"%s","failed":%s,"screenshots":%d,"safariCrashes":%s}\n' \
  "$LABEL" "$DEVICE_NAME" "$([ "$CRASHES" = 0 ] && echo false || echo true)" "$i" "$CRASHES" > "$OUT/result.json"
xcrun simctl shutdown "$UDID" || true
