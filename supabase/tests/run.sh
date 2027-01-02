#!/usr/bin/env bash
# Runs the Row Level Security tests against a throwaway Postgres container (needs Docker + Node).
# It replays the real migrations on top of minimal stand-ins for Supabase's auth/storage schemas.
#   supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
export PG_CONTAINER="${PG_CONTAINER:-wegang-pgtest}"

cleanup() { docker rm -f "$PG_CONTAINER" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup
docker run -d --name "$PG_CONTAINER" -e POSTGRES_PASSWORD=pw postgres:16-alpine >/dev/null
for _ in $(seq 1 60); do docker exec "$PG_CONTAINER" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 2

psql_run() { docker exec -i "$PG_CONTAINER" psql -U postgres -v ON_ERROR_STOP=1 -q; }
psql_run < supabase/tests/stubs.sql
psql_run < supabase/migrations/20261228000000_init_backup_schema.sql
psql_run < supabase/tests/legacy.sql   # data that exists before the group migration
psql_run < supabase/migrations/20261229000000_group_trips.sql
psql_run < supabase/migrations/20261230000000_owner_reads_own_trips.sql
psql_run < supabase/migrations/20261231000000_live_locations.sql
psql_run < supabase/migrations/20270101000000_share_links.sql
psql_run < supabase/migrations/20270102000000_trip_plan.sql
psql_run < supabase/migrations/20270103000000_poi_types.sql
psql_run < supabase/migrations/20270104000000_poi_type_names.sql
psql_run < supabase/migrations/20270105000000_profile_avatar.sql
psql_run < supabase/migrations/20270106000000_trip_departure.sql
psql_run < supabase/migrations/20270107000000_emergency.sql
psql_run < supabase/migrations/20270108000000_emergency_service_grants.sql
psql_run < supabase/migrations/20270109000000_admin_explore_places.sql
psql_run < supabase/migrations/20270110000000_explore_news.sql
psql_run < supabase/migrations/20270111000000_avatar_shared.sql
node supabase/tests/rls.mjs
node supabase/tests/live.mjs
node supabase/tests/share.mjs
node supabase/tests/plan.mjs
node supabase/tests/poitypes.mjs
node supabase/tests/avatar.mjs
node supabase/tests/departure.mjs
node supabase/tests/emergency.mjs
node supabase/tests/emergency_service.mjs
node supabase/tests/admin_explore.mjs
node supabase/tests/news.mjs
node supabase/tests/avatar_shared.mjs
