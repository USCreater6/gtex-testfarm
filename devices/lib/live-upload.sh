#!/usr/bin/env bash
# Copies the newest screenshot of one device to R2 devices/live/<label>.png every few seconds,
# so the dashboard grid shows the device as it runs. Stops when the file STOP appears.
# Needs: LABEL, DIR (where screenshots land), BUCKET, R2_ENDPOINT and R2 keys in AWS_* env.
set -u
EVERY="${SHOT_EVERY:-5}"
LAST=""
while [ ! -f "$DIR/STOP" ]; do
  NEW="$(find "$DIR" -name 'live-*.png' -newermt '-60 seconds' 2>/dev/null | sort | tail -n 1)"
  if [ -n "$NEW" ] && [ "$NEW" != "$LAST" ]; then
    aws s3 cp "$NEW" "s3://$BUCKET/devices/live/$LABEL.png" --endpoint-url "$R2_ENDPOINT" --content-type image/png --only-show-errors || true
    LAST="$NEW"
  fi
  sleep "$EVERY"
done
