// Live location sharing (Phase 4). Runs after rls.mjs, which leaves users A, B and C in place.
import assert from 'node:assert/strict';
import { A, B, C, run, val, count, fails, affected, test, state } from './lib.mjs';
const T5 = '55555555-0000-0000-0000-000000000005', T6 = '66666666-0000-0000-0000-000000000006';
const share = (trip, lat = 13.7, lng = 100.5) =>
  `insert into public.live_locations (trip_id, lat, lng, accuracy) values ('${trip}', ${lat}, ${lng}, 12) on conflict (trip_id, user_id) do update set lat = excluded.lat, lng = excluded.lng, accuracy = excluded.accuracy`;
val(A, `insert into public.trips (id, name, created_at) values ('${T5}', 'Live trip', now())`);
val(C, `insert into public.trips (id, name, created_at) values ('${T6}', 'Carol trip', now())`);
val('admin', `insert into public.trip_members (trip_id, user_id, role) values ('${T5}', '${B}', 'member')`);

test('live: members share their own position (app-style upsert) and see each other', () => {
  val(A, share(T5)); val(B, share(T5, 13.8, 100.6));
  assert.equal(count(A, `select * from public.live_locations where trip_id = '${T5}'`), 2);
  assert.equal(count(B, `select * from public.live_locations where trip_id = '${T5}'`), 2);
  val(B, share(T5, 14, 101)); // second time: update path
  assert.equal(val(A, `select lat from public.live_locations where trip_id = '${T5}' and user_id = '${B}'`), '14');
});
test('live: non-members and anon see nothing and cannot write into the trip', () => {
  assert.equal(count(C, `select * from public.live_locations where trip_id = '${T5}'`), 0);
  const r = run('anon', `select count(*) from public.live_locations`); assert.ok(!r.ok || r.out === '0');
  fails(C, share(T5), /row-level security/);
  fails(C, `insert into public.live_locations (trip_id, lat, lng) values ('${T5}', 1, 1)`, /row-level security/); // plain insert, no upsert
  fails('anon', share(T5));
});
test('live: nobody can write or move someone else position', () => {
  fails(B, `insert into public.live_locations (trip_id, user_id, lat, lng) values ('${T6}', '${C}', 1, 1)`, /row-level security/);
  fails(B, `insert into public.live_locations (trip_id, user_id, lat, lng) values ('${T5}', '${A}', 1, 1) on conflict (trip_id, user_id) do update set lat = 1`, /row-level security/);
  assert.equal(affected(B, `update public.live_locations set lat = 0 where user_id = '${A}'`), 0);
  assert.equal(affected(B, `delete from public.live_locations where user_id = '${A}'`), 0);
  assert.equal(count('admin', `select * from public.live_locations where trip_id = '${T5}' and user_id = '${A}' and lat = 13.7`), 1);
  fails(B, `update public.live_locations set trip_id = '${T6}' where user_id = '${B}'`, /row-level security/);
});
test('live: updated_at is set by the server, not by the phone', () => {
  val(B, `insert into public.live_locations (trip_id, lat, lng, updated_at) values ('${T5}', 1, 1, now() + interval '1 day') on conflict (trip_id, user_id) do update set lat = excluded.lat, updated_at = excluded.updated_at`);
  assert.equal(val('admin', `select updated_at <= now() from public.live_locations where trip_id = '${T5}' and user_id = '${B}'`), 't');
});
test('live: bad coordinates are rejected', () => {
  fails(B, share(T5, 91, 0), /check/);
  fails(B, share(T5, 0, 181), /check/);
});
test('live: turning sharing off deletes my row', () => {
  assert.equal(affected(B, `delete from public.live_locations where trip_id = '${T5}' and user_id = '${B}'`), 1);
  assert.equal(count(A, `select * from public.live_locations where trip_id = '${T5}'`), 1);
  val(B, share(T5));
});
test('live: leaving or being removed deletes the position right away; deleting the trip cascades', () => {
  val(B, `select public.leave_trip('${T5}')`);
  assert.equal(count('admin', `select * from public.live_locations where trip_id = '${T5}' and user_id = '${B}'`), 0);
  fails(B, share(T5), /row-level security/);
  assert.equal(affected(A, `delete from public.trips where id = '${T5}'`), 1);
  assert.equal(count('admin', `select * from public.live_locations where trip_id = '${T5}'`), 0);
});
console.log(`\n${state.passed} passed`);
