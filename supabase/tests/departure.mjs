// Trip departure time and reminder offsets: owner writes, members read, bad values are refused.
import assert from 'node:assert/strict';
import { A, B, C, val, count, fails, affected, test } from './lib.mjs';
const T = 'aaaaaaaa-3333-0000-0000-000000000001';
val(A, `insert into public.trips (id, name, created_at) values ('${T}', 'Road trip', now())`);
val('admin', `insert into public.trip_members (trip_id, user_id, role) values ('${T}', '${B}', 'member')`);
test('departure: a new trip has no departure time and no reminders (existing trips stay valid)', () => {
  assert.equal(val(A, `select coalesce(depart_at::text, 'none') || '|' || remind_offsets::text from public.trips where id = '${T}'`), 'none|{}');
});
test('departure: the owner sets the time and the reminders; members read them; outsiders do not', () => {
  assert.equal(affected(A, `update public.trips set depart_at = '2027-01-10T02:00:00Z', remind_offsets = '{1440,60,10}' where id = '${T}'`), 1);
  assert.equal(val(B, `select extract(epoch from depart_at)::bigint || '|' || remind_offsets::text from public.trips where id = '${T}'`), '1799546400|{1440,60,10}');
  assert.equal(count(C, `select * from public.trips where id = '${T}'`), 0);
});
test('departure: a member cannot change the departure time or the reminders', () => {
  assert.equal(affected(B, `update public.trips set depart_at = now(), remind_offsets = '{5}' where id = '${T}'`), 0);
  assert.equal(val('admin', `select remind_offsets::text from public.trips where id = '${T}'`), '{1440,60,10}');
});
test('departure: reminder values must be 1 minute to 14 days, at most 8', () => {
  for (const bad of ["'{0}'", "'{-5}'", "'{20161}'", "'{1,2,3,4,5,6,7,8,9}'"]) fails(A, `update public.trips set remind_offsets = ${bad} where id = '${T}'`, /trips_remind_offsets_valid/);
  assert.equal(affected(A, `update public.trips set remind_offsets = '{1,20160}' where id = '${T}'`), 1);
  assert.equal(affected(A, `update public.trips set remind_offsets = '{}', depart_at = null where id = '${T}'`), 1);
});
