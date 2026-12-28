// Trip plan (Phase 6): stops, ticking, quota table, plan in public links. Runs after share.mjs.
import assert from 'node:assert/strict';
import { A, B, C, run, val, count, fails, affected, test, state } from './lib.mjs';
const T8 = '88888888-0000-0000-0000-000000000008';
const S1 = '88888888-1111-0000-0000-000000000001', S2 = '88888888-1111-0000-0000-000000000002';
const stop = (id, title, pos, extra = '') =>
  `insert into public.plan_stops (id, trip_id, kind, title, lat, lng, position${extra ? ', ' + extra.split('|')[0] : ''}) values ('${id}', '${T8}', 'poi', '${title}', 18.8, 98.9, ${pos}${extra ? ', ' + extra.split('|')[1] : ''})`;
val(A, `insert into public.trips (id, name, created_at) values ('${T8}', 'Planned trip', now())`);
val('admin', `insert into public.trip_members (trip_id, user_id, role) values ('${T8}', '${B}', 'member')`);

test('plan: only the owner adds stops; members, outsiders and anon cannot', () => {
  val(A, stop(S1, 'Meet at the cafe', 0));
  val(A, stop(S2, 'Fuel stop', 1, 'planned_at|now()'));
  fails(B, stop('88888888-1111-0000-0000-000000000003', 'Bob stop', 2), /row-level security/);
  fails(C, stop('88888888-1111-0000-0000-000000000004', 'Carol stop', 2), /row-level security/);
  fails('anon', stop('88888888-1111-0000-0000-000000000005', 'Anon stop', 2));
  assert.equal(count('admin', `select * from public.plan_stops where trip_id = '${T8}'`), 2);
});
test('plan: members read the plan; outsiders and anon see nothing', () => {
  assert.equal(count(A, `select * from public.plan_stops where trip_id = '${T8}'`), 2);
  assert.equal(count(B, `select * from public.plan_stops where trip_id = '${T8}'`), 2);
  assert.equal(count(C, `select * from public.plan_stops where trip_id = '${T8}'`), 0);
  const r = run('anon', `select count(*) from public.plan_stops`); assert.ok(!r.ok || r.out === '0');
});
test('plan: members cannot edit, move or delete stops, not even by upsert', () => {
  assert.equal(affected(B, `update public.plan_stops set title = 'hacked' where id = '${S1}'`), 0);
  assert.equal(affected(B, `update public.plan_stops set done_at = now() where id = '${S1}'`), 0);
  assert.equal(affected(B, `delete from public.plan_stops where id = '${S1}'`), 0);
  fails(B, `insert into public.plan_stops (id, trip_id, kind, title, lat, lng, position) values ('${S1}', '${T8}', 'poi', 'takeover', 1, 1, 0) on conflict (id) do update set title = excluded.title`, /row-level security/);
  assert.equal(val('admin', `select title from public.plan_stops where id = '${S1}'`), 'Meet at the cafe');
});
test('plan: the owner edits and reorders (app-style upsert without the done fields keeps them)', () => {
  val(A, `select public.set_plan_stop_done('${S1}', true)`);
  val(A, `insert into public.plan_stops (id, trip_id, kind, title, note, lat, lng, position, planned_at) values ('${S1}', '${T8}', 'meetup', 'Meet at the cafe', 'bring water', 18.8, 98.9, 1, null), ('${S2}', '${T8}', 'fuel', 'Fuel stop', '', 18.9, 98.9, 0, null) on conflict (id) do update set kind = excluded.kind, note = excluded.note, position = excluded.position, lat = excluded.lat, planned_at = excluded.planned_at`);
  assert.equal(val(A, `select kind || '|' || position || '|' || (done_at is not null) from public.plan_stops where id = '${S1}'`), 'meetup|1|true');
  assert.equal(val(A, `select position from public.plan_stops where id = '${S2}'`), '0');
});
test('plan: ticking a stop: any member, server time, who did it; unticking clears it', () => {
  val(B, `select public.set_plan_stop_done('${S2}', true)`);
  assert.equal(val('admin', `select (done_at is not null) || '|' || (done_by = '${B}')::text from public.plan_stops where id = '${S2}'`), 'true|true');
  assert.equal(val('admin', `select done_at <= now() from public.plan_stops where id = '${S2}'`), 't');
  val(B, `select public.set_plan_stop_done('${S2}', false)`);
  assert.equal(val('admin', `select (done_at is null) and (done_by is null) from public.plan_stops where id = '${S2}'`), 't');
});
test('plan: outsiders, anon and unknown stops cannot be ticked', () => {
  fails(C, `select public.set_plan_stop_done('${S1}', true)`, /forbidden/);
  fails(B, `select public.set_plan_stop_done('99999999-9999-9999-9999-999999999999', true)`, /forbidden/);
  fails('anon', `select public.set_plan_stop_done('${S1}', true)`, /permission denied/);
});
test('plan: bad kind, title and coordinates are rejected', () => {
  fails(A, `insert into public.plan_stops (id, trip_id, kind, title, lat, lng, position) values (gen_random_uuid(), '${T8}', 'beach', 'x', 1, 1, 5)`, /check/);
  fails(A, `insert into public.plan_stops (id, trip_id, kind, title, lat, lng, position) values (gen_random_uuid(), '${T8}', 'poi', '', 1, 1, 5)`, /check/);
  fails(A, `insert into public.plan_stops (id, trip_id, kind, title, lat, lng, position) values (gen_random_uuid(), '${T8}', 'poi', 'x', 91, 1, 5)`, /check/);
  fails(A, `insert into public.plan_stops (id, trip_id, kind, title, lat, lng, position) values (gen_random_uuid(), '${T8}', 'poi', 'x', 1, 1, -1)`, /check/);
});
test('plan: a plan holds at most 100 stops', () => {
  val('admin', `insert into public.plan_stops (id, trip_id, user_id, kind, title, lat, lng, position) select gen_random_uuid(), '${T8}', '${A}', 'other', 's' || g, 1, 1, 10 + g from generate_series(1, 98) g`);
  assert.equal(count('admin', `select * from public.plan_stops where trip_id = '${T8}'`), 100);
  fails(A, stop('88888888-1111-0000-0000-000000000009', 'one too many', 200), /too_many_stops/);
  val('admin', `delete from public.plan_stops where title like 's%'`);
});
test('plan: places quota: counts per person per day, stops at the daily cap, only the service role can use it', () => {
  fails(A, `select public.bump_places_usage('${A}', 5, 100)`, /permission denied/);
  fails('anon', `select public.bump_places_usage('${A}', 5, 100)`, /permission denied/);
  fails(A, `select * from public.places_usage`, /permission denied/);
  fails(A, `insert into public.places_usage (user_id, day, count) values ('${A}', current_date, 0)`, /permission denied/);
});
test('plan: places quota: daily cap per person, monthly cap for everyone', () => {
  const bump = (u, d, m) => val('service', `select public.bump_places_usage('${u}', ${d}, ${m})`);
  assert.deepEqual([1, 2, 3].map(() => bump(A, 3, 100)), ['t', 't', 't']);
  assert.equal(bump(A, 3, 100), 'f'); // 4th search today
  assert.equal(val('admin', `select count from public.places_usage where user_id = '${A}'`), '3'); // a refused search is not counted
  assert.equal(bump(B, 3, 100), 't'); // someone else still can
  assert.equal(bump(B, 3, 4), 'f'); // 4 searches this month in total, monthly cap 4
  run('admin', `delete from public.places_usage`);
});
test('plan: shared links include the plan only when the owner allows it, without account ids or who ticked', () => {
  const get = (t) => JSON.parse(val('service', `select public.get_shared_trip('${t}')`));
  const off = val(A, `select public.create_share_link('${T8}')`);
  assert.deepEqual(get(off).plan, []); assert.equal(get(off).show_plan, false);
  const on = val(A, `select public.create_share_link('${T8}', true, true, true)`);
  const d = get(on);
  assert.equal(d.show_plan, true); assert.equal(d.plan.length, 2);
  assert.deepEqual(d.plan.map((s) => s.position), [0, 1]);
  assert.deepEqual(Object.keys(d.plan[0]).sort(), ['done_at', 'kind', 'lat', 'lng', 'note', 'planned_at', 'position', 'title']);
  const text = JSON.stringify(d.plan); for (const id of [A, B, T8, S1, S2]) assert.ok(!text.includes(id), `leaks ${id}`);
  assert.ok(d.plan[1].done_at, 'a ticked stop shows as done');
});
test('plan: deleting the trip removes its plan', () => {
  assert.equal(affected(A, `delete from public.trips where id = '${T8}'`), 1);
  assert.equal(count('admin', `select * from public.plan_stops where trip_id = '${T8}'`), 0);
});
console.log(`\n${state.passed} passed`);
