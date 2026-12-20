#!/usr/bin/env bash
# Run state in R2 for the admin desk and the public count page.
#   scripts/farm-state.sh start <runId> <load|phones>            mark a run as going on now, publish
#   scripts/farm-state.sh end   <runId> <load|phones> <tested>   add the demo accounts it tested, clear the mark, publish
#   scripts/farm-state.sh set   <runId> <load|phones> <tested>   correct one run's count (no running mark change), publish
#   scripts/farm-state.sh publish                               rebuild state/summary.json
# Needs R2 access (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, R2_ENDPOINT, BUCKET); TEST_API_URL/TEST_KEY optional.
set -euo pipefail
S3() { aws s3 "$@" --endpoint-url "$R2_ENDPOINT" --only-show-errors; }
RUN="${2:-}"; KIND="${3:-load}"
case "${1:-}" in start|end|set) [[ "$RUN" =~ ^[0-9]{1,20}$ ]] || { echo "bad run id"; exit 1; } ;; esac
[[ "$KIND" =~ ^(load|phones)$ ]] || { echo "bad kind"; exit 1; }
NOW="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
W="$(mktemp -d)"
case "${1:-}" in
  start)
    echo "{\"kind\":\"$KIND\",\"since\":\"$NOW\"}" > "$W/run.json"
    S3 cp "$W/run.json" "s3://$BUCKET/state/running/$RUN.json" --content-type application/json
    ;;
  end)
    N="${4:-0}"; [[ "$N" =~ ^[0-9]{1,6}$ ]] || N=0
    echo "{\"kind\":\"$KIND\",\"accounts\":$N,\"at\":\"$NOW\"}" > "$W/tested.json"
    S3 cp "$W/tested.json" "s3://$BUCKET/state/tested/$RUN.json" --content-type application/json
    S3 rm "s3://$BUCKET/state/running/$RUN.json" || true
    echo "This run tested $N demo accounts"
    ;;
  set)
    N="${4:-0}"; [[ "$N" =~ ^[0-9]{1,6}$ ]] || { echo "bad count"; exit 1; }
    echo "{\"kind\":\"$KIND\",\"accounts\":$N,\"at\":\"$NOW\",\"corrected\":true}" > "$W/tested.json"
    S3 cp "$W/tested.json" "s3://$BUCKET/state/tested/$RUN.json" --content-type application/json
    echo "Run $RUN now counts $N demo accounts"
    ;;
  publish) ;;
  *) echo "usage: farm-state.sh start|end|publish ..."; exit 1 ;;
esac
mkdir -p "$W/tested" "$W/running"
S3 cp "s3://$BUCKET/runs/index.json" "$W/index.json" 2>/dev/null || echo '[]' > "$W/index.json"
S3 cp "s3://$BUCKET/state/tested/" "$W/tested/" --recursive 2>/dev/null || true
S3 cp "s3://$BUCKET/state/running/" "$W/running/" --recursive 2>/dev/null || true
S3 cp "s3://$BUCKET/state/summary.json" "$W/prev.json" 2>/dev/null || echo '{}' > "$W/prev.json"
node scripts/summary.mjs "$W"
S3 cp "$W/summary.json" "s3://$BUCKET/state/summary.json" --content-type application/json
