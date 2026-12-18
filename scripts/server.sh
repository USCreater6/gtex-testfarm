#!/usr/bin/env bash
# Test server on demand.
#   scripts/server.sh start  -> start the gtex-role=test instance if /health does not answer, wait until it does
#   scripts/server.sh stop   -> stop it, but only when no other farm run is queued or running
# Needs AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY (the limited dashboard user), TEST_API_URL,
# and for stop: GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID.
set -euo pipefail
export AWS_DEFAULT_REGION=ap-south-1
case "${TEST_API_URL:-}" in
  https://api.gtex.gaurilabs.com*) echo "::error::Live server refused"; exit 1 ;;
  https://*) ;;
  *) echo "::error::TEST_API_URL must be https"; exit 1 ;;
esac
instance() { aws ec2 describe-instances --filters Name=tag:gtex-role,Values=test Name=instance-state-name,Values=pending,running,stopping,stopped --query 'Reservations[0].Instances[0].InstanceId' --output text; }

case "${1:-}" in
  start)
    if curl -fsS --max-time 10 "$TEST_API_URL/health" >/dev/null; then echo "Test server is up"; exit 0; fi
    if [ -z "${AWS_ACCESS_KEY_ID:-}" ]; then echo "::error::Test server is not answering and no AWS key is set to start it"; exit 1; fi
    ID="$(instance)"
    [ -n "$ID" ] && [ "$ID" != "None" ] || { echo "::error::No test server found (tag gtex-role=test)"; exit 1; }
    STATE="$(aws ec2 describe-instances --instance-ids "$ID" --query 'Reservations[0].Instances[0].State.Name' --output text)"
    [ "$STATE" = "stopping" ] && aws ec2 wait instance-stopped --instance-ids "$ID"
    echo "Starting $ID"
    aws ec2 start-instances --instance-ids "$ID" >/dev/null
    aws ec2 wait instance-running --instance-ids "$ID"
    for i in $(seq 1 40); do
      if curl -fsS --max-time 10 "$TEST_API_URL/health" >/dev/null; then echo "Test server is up"; exit 0; fi
      sleep 15
    done
    echo "::error::Test server did not come up in 10 minutes"; exit 1
    ;;
  stop)
    if [ -z "${AWS_ACCESS_KEY_ID:-}" ]; then echo "No AWS key set, leaving the test server as it is"; exit 0; fi
    BUSY=0
    for wf in run.yml devices.yml robo.yml; do
      for st in queued in_progress waiting; do
        n="$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$wf/runs?status=$st&per_page=50" \
              --jq "[.workflow_runs[] | select(.id != $GITHUB_RUN_ID)] | length" 2>/dev/null || echo 1)"
        BUSY=$((BUSY + n))
      done
    done
    if [ "$BUSY" -gt 0 ]; then echo "Another farm run is queued or running, leaving the test server on"; exit 0; fi
    ID="$(instance)"
    [ -n "$ID" ] && [ "$ID" != "None" ] || { echo "No test server found"; exit 0; }
    echo "Stopping $ID"
    aws ec2 stop-instances --instance-ids "$ID" >/dev/null
    ;;
  *) echo "usage: server.sh start|stop"; exit 2 ;;
esac
