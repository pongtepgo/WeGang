// Place types. Runs after plan.mjs; users A, B and C exist.
import assert from 'node:assert/strict';
import { A, B, C, run, val, count, fails, affected, test, state } from './lib.mjs';
const T10 = 'aaaaaaaa-1010-0000-0000-000000000010', T11 = 'cccccccc-1111-0000-0000-000000000011';
const X1 = 'aaaaaaaa-2222-0000-0000-000000000001', X2 = 'aaaaaaaa-2222-0000-0000-000000000002', XC = 'cccccccc-2222-0000-0000-000000000001';
const hexId = (u) => u.replace(/-/g, '');
const typeSql = (id, name, emoji = '☕', color = '#8d5524', pos = 0) =>
  `insert into public.poi_types (id, name, emoji, color, position) values ('${id}', '${name}', '${emoji}', '${color}', ${pos}) on conflict (id) do update set name = excluded.name, emoji = excluded.emoji, color = excluded.color, position = excluded.position`;
val(A, `insert into public.trips (id, name, created_at) values ('${T10}', 'A trip', now())`);
val(C, `insert into public.trips (id, name, created_at) values ('${T11}', 'C trip', now())`);
val('admin', `insert into public.trip_members (trip_id, user_id, role) values ('${T10}', '${B}', 'member'), ('${T10}', '${C}', 'member'), ('${T11}', '${A}', 'member')`);

test('types: a person manages their own list (app-style upsert creates, then edits)', () => {
  val(A, typeSql(X1, 'Cafe hopping')); val(A, typeSql(X2, 'Sunset spot', '🌇', '#e8590c', 1));
  val(A, typeSql(X1, 'Cafe stop', '☕', '#8d5524', 0));
  assert.equal(val(A, `select name from public.poi_types where id = '${X1}'`), 'Cafe stop');
  assert.equal(count(A, `select * from public.poi_types where user_id = '${A}'`), 2);
  val(C, typeSql(XC, 'Carol type'));
});
test('types: people in a trip the owner owns read the owner list; outsiders and anon do not', () => {
  assert.equal(count(B, `select * from public.poi_types where user_id = '${A}'`), 2);
  assert.equal(count(C, `select * from public.poi_types where user_id = '${A}'`), 2); // C is also a member of A's trip
  assert.equal(count(A, `select * from public.poi_types where user_id = '${C}'`), 1); // A is a member of C's trip
  const r = run('anon', `select count(*) from public.poi_types`); assert.ok(!r.ok || r.out === '0');
});
test('types: being in the same trip is not enough, the list must belong to that trips owner', () => {
  // B and C are both only members of A's trip: B must not see C's list.
  assert.equal(count(B, `select * from public.poi_types where user_id = '${C}'`), 0);
  // B has no trip with C as owner; and C owns T11 but B is not in it.
  assert.equal(count(B, `select * from public.poi_types`), 2);
});
test('types: members cannot change, delete or add to the owner list, or write under someone elses name', () => {
  assert.equal(affected(B, `update public.poi_types set name = 'hacked' where id = '${X1}'`), 0);
  assert.equal(affected(B, `delete from public.poi_types where id = '${X1}'`), 0);
  fails(B, `insert into public.poi_types (id, user_id, name, emoji, color) values (gen_random_uuid(), '${A}', 'spoof', 'x', '#000000')`, /row-level security/);
  fails(B, typeSql(X1, 'takeover'), /row-level security/);
  assert.equal(val('admin', `select name from public.poi_types where id = '${X1}'`), 'Cafe stop');
});
test('types: leaving the trip ends the access to the owner list', () => {
  val(B, `select public.leave_trip('${T10}')`);
  assert.equal(count(B, `select * from public.poi_types where user_id = '${A}'`), 0);
  val('admin', `insert into public.trip_members (trip_id, user_id, role) values ('${T10}', '${B}', 'member')`);
});
test('types: name, emoji and colour are checked', () => {
  const bad = (name, emoji, color) => fails(A, `insert into public.poi_types (id, name, emoji, color) values (gen_random_uuid(), '${name}', '${emoji}', '${color}')`, /check/);
  bad('', '☕', '#112233'); bad('x'.repeat(41), '☕', '#112233'); bad('ok', '', '#112233'); bad('ok', 'e'.repeat(17), '#112233');
  bad('ok', '☕', 'red'); bad('ok', '☕', '#12345'); bad('ok', '☕', '#12345g');
});
test('types: at most 30 per person', () => {
  val('admin', `insert into public.poi_types (id, user_id, name, emoji, color) select gen_random_uuid(), '${C}', 't' || g, 'x', '#112233' from generate_series(1, 29) g`);
  assert.equal(count('admin', `select * from public.poi_types where user_id = '${C}'`), 30);
  fails(C, typeSql('cccccccc-2222-0000-0000-000000000099', 'one too many'), /too_many_types/);
  val('admin', `delete from public.poi_types where user_id = '${C}' and name like 't%'`);
});
test('types: a place stores a type (built-in key or custom id), up to 40 characters', () => {
  val(A, `insert into public.pois (id, trip_id, title, lat, lng, created_at, type) values ('aaaaaaaa-3333-0000-0000-000000000001', '${T10}', 'Cafe', 1, 1, now(), '${hexId(X1)}')`);
  val(B, `insert into public.pois (id, trip_id, title, lat, lng, created_at, type) values ('aaaaaaaa-3333-0000-0000-000000000002', '${T10}', 'Viewpoint', 2, 2, now(), 'viewpoint')`);
  val(A, `insert into public.pois (id, trip_id, title, lat, lng, created_at, type) values ('aaaaaaaa-3333-0000-0000-000000000003', '${T10}', 'No type', 3, 3, now(), null)`);
  fails(A, `insert into public.pois (id, trip_id, title, lat, lng, created_at, type) values (gen_random_uuid(), '${T10}', 'x', 1, 1, now(), '${'t'.repeat(41)}')`, /check/);
  assert.equal(val(A, `select type from public.pois where id = 'aaaaaaaa-3333-0000-0000-000000000002'`), 'viewpoint');
});
test('types: deleting a type leaves places alone (the app shows them as general)', () => {
  val(A, typeSql('aaaaaaaa-2222-0000-0000-000000000003', 'Temporary'));
  val(A, `insert into public.pois (id, trip_id, title, lat, lng, created_at, type) values ('aaaaaaaa-3333-0000-0000-000000000004', '${T10}', 'Uses temporary', 1, 1, now(), 'aaaaaaaa222200000000000000000003')`);
  assert.equal(affected(A, `delete from public.poi_types where id = 'aaaaaaaa-2222-0000-0000-000000000003'`), 1);
  assert.equal(val('admin', `select type from public.pois where id = 'aaaaaaaa-3333-0000-0000-000000000004'`), 'aaaaaaaa222200000000000000000003');
});
test('types: a public link carries each place type and only the custom types those places use', () => {
  const token = val(A, `select public.create_share_link('${T10}')`);
  const d = JSON.parse(val('service', `select public.get_shared_trip('${token}')`));
  assert.deepEqual(d.pois.map((p) => p.type ?? 'none').sort(), ['aaaaaaaa222200000000000000000003', hexId(X1), 'none', 'viewpoint'].sort());
  assert.deepEqual(d.poi_types.map((t) => [t.key, t.name, t.emoji, t.color]), [[hexId(X1), 'Cafe stop', '☕', '#8d5524']], 'the unused type and the deleted type are not included');
  const text = JSON.stringify(d); for (const id of [A, B, C, T10, X1]) assert.ok(!text.includes(id), `leaks ${id}`);
});
console.log(`\n${state.passed} passed`);
