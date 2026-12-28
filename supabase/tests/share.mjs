// Public share links (Phase 5). Runs after rls.mjs and live.mjs, which leave users A, B and C in place.
import assert from 'node:assert/strict';
import { A, B, C, run, val, count, fails, affected, test, state } from './lib.mjs';
const T7 = '77777777-0000-0000-0000-000000000007';
val(A, `insert into public.trips (id, name, note, created_at) values ('${T7}', 'Shared trip', 'north', now())`);
val('admin', `insert into public.trip_members (trip_id, user_id, role) values ('${T7}', '${B}', 'member')`);
val(A, `insert into public.pois (id, trip_id, title, lat, lng, created_at) values ('77777777-1111-0000-0000-000000000001','${T7}','Cafe',18.8,98.9,now())`);
val(B, `insert into public.pois (id, trip_id, title, lat, lng, created_at) values ('77777777-1111-0000-0000-000000000002','${T7}','View',18.9,98.8,now())`);
val(A, `insert into public.media (id, trip_id, kind, taken_at, storage_path) values ('77777777-2222-0000-0000-000000000001','${T7}','photo',now(),'${A}/${T7}/p.jpg')`);
val(A, `insert into public.media (id, trip_id, kind, taken_at) values ('77777777-2222-0000-0000-000000000002','${T7}','photo',now())`); // not uploaded yet
val(B, `insert into public.track_points (trip_id, session, ts, lat, lng) values ('${T7}',1,'2026-12-29T10:00:00Z',18.8,98.9), ('${T7}',1,'2026-12-29T10:01:00Z',18.81,98.91)`);
val(B, `insert into public.live_locations (trip_id, lat, lng) values ('${T7}', 18.8, 98.9)`);
const get = (token) => JSON.parse(val('service', `select public.get_shared_trip('${token}')`) || 'null');
let token;

test('share: only the owner creates a link; it is a 64-char hex token', () => {
  fails(B, `select public.create_share_link('${T7}')`, /forbidden/);
  fails(C, `select public.create_share_link('${T7}')`, /forbidden/);
  fails('anon', `select public.create_share_link('${T7}')`, /permission denied/);
  token = val(A, `select public.create_share_link('${T7}')`);
  assert.match(token, /^[0-9a-f]{64}$/);
});
test('share: the token is readable by the owner only; nobody can write the table directly', () => {
  assert.equal(count(A, `select * from public.trip_share_links where trip_id = '${T7}'`), 1);
  assert.equal(count(B, `select * from public.trip_share_links`), 0);
  assert.equal(count(C, `select * from public.trip_share_links`), 0);
  const r = run('anon', `select count(*) from public.trip_share_links`); assert.ok(!r.ok || r.out === '0');
  fails(A, `insert into public.trip_share_links (trip_id, token) values ('${T7}', '${'a'.repeat(64)}')`, /permission denied/);
  fails(A, `update public.trip_share_links set show_routes = false`, /permission denied/);
});
test('share: only the service role can read a shared trip; anon and members cannot call it', () => {
  fails('anon', `select public.get_shared_trip('${token}')`, /permission denied/);
  fails(B, `select public.get_shared_trip('${token}')`, /permission denied/);
  fails(A, `select public.get_shared_trip('${token}')`, /permission denied/);
});
test('share: shared data has trip, people as numbers, places, uploaded media, routes; no ids, no live locations', () => {
  const d = get(token);
  assert.equal(d.trip.name, 'Shared trip');
  assert.deepEqual(d.people.map((p) => [p.n, p.member]), [[1, true], [2, true]]);
  assert.equal(d.pois.length, 2);
  assert.deepEqual(d.pois.map((p) => p.by).sort(), [1, 2]);
  assert.equal(d.media.length, 1, 'media without a file is left out');
  assert.equal(d.points.length, 2); assert.equal(d.points[0][0], 2);
  assert.equal(d.media[0].path, `${A}/${T7}/p.jpg`); // for signing by the Edge Function only
  const text = JSON.stringify({ ...d, media: d.media.map(({ path, ...m }) => m) });
  for (const id of [A, B, T7]) assert.ok(!text.includes(id), `leaks ${id}`);
  assert.ok(!('live' in d) && !text.includes('live'));
});
test('share: unknown, malformed and injected tokens give null', () => {
  for (const t of ['0'.repeat(64), 'abc', '', "' or 1=1 --"]) assert.equal(get(t.replace(/'/g, "''")), null);
});
test('share: routes can be left out', () => {
  const t2 = val(A, `select public.create_share_link('${T7}', false, true)`);
  const d = get(t2); assert.equal(d.show_routes, false); assert.deepEqual(d.points, []);
  token = t2;
});
test('share: a new link replaces the old one; revoking kills it; only the owner can revoke', () => {
  const old = token;
  token = val(A, `select public.create_share_link('${T7}')`);
  assert.equal(get(old), null);
  assert.ok(get(token));
  fails(B, `select public.revoke_share_link('${T7}')`, /forbidden/);
  val(A, `select public.revoke_share_link('${T7}')`);
  assert.equal(get(token), null);
});
test('share: someone who left keeps showing as a former person; deleting the trip removes the link', () => {
  token = val(A, `select public.create_share_link('${T7}')`);
  val(B, `select public.leave_trip('${T7}')`);
  const d = get(token);
  assert.deepEqual(d.people.map((p) => [p.n, p.member]), [[1, true], [2, false]]);
  assert.equal(d.pois.length, 2);
  assert.equal(affected(A, `delete from public.trips where id = '${T7}'`), 1);
  assert.equal(count('admin', `select * from public.trip_share_links`), 0);
  assert.equal(get(token), null);
});
console.log(`\n${state.passed} passed`);
