// Profile pictures shared with trip friends only. Runs last; users A, B, C exist.
import assert from 'node:assert/strict';
import { A, B, C, run, val, count, test } from './lib.mjs';
const T = 'aaaaaaaa-5555-0000-0000-000000000001';
const D = 'dddddddd-0000-0000-0000-00000000000e';
val('admin', `insert into auth.users (id, email) values ('${D}', 'dora@example.com'); insert into public.profiles (id, display_name) values ('${D}', 'Dora') on conflict do nothing`);
val(A, `insert into public.trips (id, name, created_at) values ('${T}', 'Pic trip', now())`);
val('admin', `insert into public.trip_members (trip_id, user_id, role) values ('${T}', '${D}', 'member')`);
for (const who of [A, D, C]) val(who, `insert into storage.objects (bucket_id, name, owner_id) values ('avatars', '${who}/avatar.jpg', '${who}') on conflict do nothing`);
test('avatars: people in the same trip see each other pictures; others do not', () => {
  assert.equal(count(D, `select * from storage.objects where bucket_id = 'avatars' and name = '${A}/avatar.jpg'`), 1);
  assert.equal(count(A, `select * from storage.objects where bucket_id = 'avatars' and name = '${D}/avatar.jpg'`), 1);
  assert.equal(count(D, `select * from storage.objects where bucket_id = 'avatars' and name = '${C}/avatar.jpg'`), 0, 'C shares no trip with D');
  const anon = run('anon', `select count(*) from storage.objects where bucket_id = 'avatars'`); assert.ok(!anon.ok || anon.out === '0');
});
test('avatars: a friend can still not replace or delete my picture, and odd file names are ignored safely', () => {
  assert.equal(Number(val(D, `with x as (delete from storage.objects where bucket_id = 'avatars' and name = '${A}/avatar.jpg' returning 1) select count(*) from x`)), 0);
  assert.ok(!run(D, `insert into storage.objects (bucket_id, name, owner_id) values ('avatars', '${A}/evil.jpg', '${D}')`).ok);
  val('admin', `insert into storage.objects (bucket_id, name, owner_id) values ('avatars', 'not-a-uuid/x.jpg', 'x')`);
  assert.equal(count(D, `select * from storage.objects where bucket_id = 'avatars' and name = 'not-a-uuid/x.jpg'`), 0);
});
test('avatars: leaving the trip stops it', () => {
  val('admin', `delete from public.trip_members where trip_id = '${T}' and user_id = '${D}'`);
  assert.equal(count(D, `select * from storage.objects where bucket_id = 'avatars' and name = '${A}/avatar.jpg'`), 0);
});
