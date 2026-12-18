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
# Each Xcode on GitHub's macOS image ships its own iPhone models. Use the asked model if it is there,
# otherwise the newest iPhone the image has, so a new runner image never fails the run.
pick() { xcrun simctl list devices available | grep -E "$1" | tail -n 1 | sed -E 's/.*\(([0-9A-F-]{36})\).*/\1/' || true; }
UDID="$(pick "^ +${DEVICE_NAME} \\(")"
if [ -z "$UDID" ]; then
  UDID="$(pick '^ +iPhone [0-9]+ \(')"
  [ -n "$UDID" ] || UDID="$(pick '^ +iPhone')"
  DEVICE_NAME="$(xcrun simctl list devices available | grep "$UDID" | sed -E 's/^ +(.*) \([0-9A-F-]{36}\).*/\1/' || true)"
  echo "No ${IPHONE_MODEL:-iPhone 15} here, using ${DEVICE_NAME:-unknown}"
fi
if [ -z "$UDID" ]; then echo "No iPhone simulator on this runner"; xcrun simctl list devices available || true; exit 1; fi
echo "iPhone: ${DEVICE_NAME} (${UDID})"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b

xcrun simctl io "$UDID" recordVideo --codec=h264 "$OUT/video.mp4" &
REC=$!
# Safari's first start on a fresh simulator runs a one-time setup and can time out, so start Safari
# on its own first, give it time, then open the page, trying a few times before giving up.
for try in 1 2 3 4 5 6 7 8; do
  xcrun simctl launch "$UDID" com.apple.mobilesafari >/dev/null 2>&1 || true
  sleep 10
  if xcrun simctl openurl "$UDID" "$WEB_URL"; then break; fi
  echo "Safari did not open yet (try $try), waiting"
  [ "$try" = 8 ] && { echo "Safari never opened"; kill -INT "$REC" || true; exit 1; }
  xcrun simctl terminate "$UDID" com.apple.mobilesafari >/dev/null 2>&1 || true
  sleep 15
done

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
