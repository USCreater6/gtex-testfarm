#!/usr/bin/env bash
# The farm stops once it has tested the goal number of demo accounts (20,000 unless the repository
# variable FARM_GOAL says otherwise). Exits 1 when the goal is reached, 0 when runs may go on.
# To turn the farm back on: set FARM_GOAL to a higher number (Settings > Secrets and variables >
# Actions > Variables). Needs R2 access (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, R2_ENDPOINT, BUCKET).
set -euo pipefail
GOAL="${FARM_GOAL:-25000}"
[[ "$GOAL" =~ ^[0-9]{1,7}$ ]] || GOAL=25000
TOTAL="$(aws s3 cp "s3://$BUCKET/state/summary.json" - --endpoint-url "$R2_ENDPOINT" 2>/dev/null \
  | node -p 'const t = JSON.parse(require("fs").readFileSync(0)).testedTotal; Number.isInteger(t) ? t : 0' 2>/dev/null || echo 0)"
if [ "$TOTAL" -ge "$GOAL" ]; then
  echo "::warning::The farm has tested $TOTAL demo accounts (goal $GOAL), so it is stopped. To turn it back on, raise the repository variable FARM_GOAL."
  exit 1
fi
echo "Demo accounts tested: $TOTAL of $GOAL"
