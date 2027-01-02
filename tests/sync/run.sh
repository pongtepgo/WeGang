#!/usr/bin/env bash
# Runs the sync/restore/shared-trip tests against in-memory SQLite and a fake backend.
# Needs Node 24+ (type stripping and module hooks). Usage: tests/sync/run.sh
set -euo pipefail
cd "$(dirname "$0")"
status=0
for suite in single-user restore shared live route places plan poitypes avatar reminders emergency explore markdown theme disclosure ui-rules; do
  echo "== $suite"
  node --no-warnings "$suite.mjs" || status=1
done
exit $status
