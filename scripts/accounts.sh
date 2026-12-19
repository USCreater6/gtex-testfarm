#!/usr/bin/env bash
# Fresh demo accounts for one run, so no run ever reuses an account another run touched.
#   scripts/accounts.sh make  <prefix> <count> <app_accounts>   make <count> new test accounts, paired as contacts
#   scripts/accounts.sh clean <prefix>                          delete every test account with that prefix
# The make step runs the seed tool that GM1 builds and stores in the private R2 bucket (tools/seed.mjs),
# because making real device keys needs GM1's app code. Needs TEST_API_URL, TEST_KEY, TEST_PASSWORD,
# R2 access (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, R2_ENDPOINT, BUCKET).
set -euo pipefail
TEST_HOST="${TEST_API_HOST:-test-api.gtex.gaurilabs.com}"
case "${TEST_API_URL:-}" in
  "https://$TEST_HOST"|"https://$TEST_HOST/") ;;
  *) echo "::error::TEST_API_URL must be https://$TEST_HOST"; exit 1 ;;
esac
API="${TEST_API_URL%/}"
PREFIX="${2:-}"
# Run prefixes only (tr..._ for load runs, td..._ for phone runs): never the shared pool, never all accounts.
[[ "$PREFIX" =~ ^t[rd][a-z0-9]{4,10}_$ ]] || { echo "::error::bad run prefix '$PREFIX'"; exit 1; }

case "${1:-}" in
  make)
    COUNT="${3:-}"; APP="${4:-0}"
    [[ "$COUNT" =~ ^[0-9]{1,5}$ ]] && [ "$COUNT" -ge 2 ] && [ "$COUNT" -le 20000 ] && [ $((COUNT % 2)) -eq 0 ] || { echo "::error::count must be an even number 2-20000"; exit 1; }
    [[ "$APP" =~ ^[0-9]{1,5}$ ]] || { echo "::error::app accounts must be a number"; exit 1; }
    TOOL="${RUNNER_TEMP:-/tmp}/seedtool"
    rm -rf "$TOOL" && mkdir -p "$TOOL"
    aws s3 cp "s3://$BUCKET/tools/seed.mjs" "$TOOL/seed.mjs" --endpoint-url "$R2_ENDPOINT" --only-show-errors \
      || { echo "::error::tools/seed.mjs is missing in R2. Run GM1's 'Test farm - build test apps' workflow once."; exit 1; }
    START=$(date +%s)
    PREFIX="$PREFIX" COUNT="$COUNT" APP_ACCOUNTS="$APP" CONCURRENCY="${CONCURRENCY:-16}" node "$TOOL/seed.mjs"
    echo "Made $COUNT new demo accounts ($PREFIX) in $(( $(date +%s) - START )) s"
    ;;
  clean)
    # One call deletes in batches on the server; a long one may outlive the HTTP request, so check and repeat.
    for i in 1 2 3 4 5 6; do
      curl -sS --max-time 600 -X POST -H "x-gtex-test-key: $TEST_KEY" -H 'content-type: application/json' \
        -d "{\"prefix\":\"$PREFIX\"}" "$API/test/cleanup" || true
      echo
      LEFT="$(curl -fsS --max-time 60 -X POST -H "x-gtex-test-key: $TEST_KEY" -H 'content-type: application/json' \
        -d "{\"prefix\":\"$PREFIX\",\"limit\":1}" "$API/test/sessions" | node -p 'JSON.parse(require("fs").readFileSync(0)).sessions.length' || echo 1)"
      [ "$LEFT" = 0 ] && { echo "Deleted every demo account of this run ($PREFIX)"; exit 0; }
      sleep 10
    done
    echo "::warning::Some demo accounts of this run ($PREFIX) are still there; the next clean-up removes them"
    ;;
  *) echo "usage: accounts.sh make|clean <prefix> ..."; exit 1 ;;
esac
