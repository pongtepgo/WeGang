// What the send-emergency Edge Function does as the service role must be allowed (it failed with HTTP 500 when it was not).
import assert from 'node:assert/strict';
import { A, B, val, count, test } from './lib.mjs';
const T = 'aaaaaaaa-4444-0000-0000-000000000009';
val(A, `insert into public.trips (id, name, created_at) values ('${T}', 'Service trip', now())`);
val('admin', `insert into public.trip_members (trip_id, user_id, role) values ('${T}', '${B}', 'member')`);
val(B, `select public.register_push_token('ExponentPushToken[servicetestservicetest]')`);
test('service role: reads the members, their tokens, the sender name and the trip name', () => {
  assert.equal(count('service', `select user_id from public.trip_members where trip_id = '${T}'`), 2);
  assert.equal(count('service', `select token, user_id from public.push_tokens where user_id in ('${B}')`), 1);
  val('service', `select display_name from public.profiles where id = '${A}'`);
  assert.equal(val('service', `select name from public.trips where id = '${T}'`), 'Service trip');
});
test('service role: counts recent alerts, saves an alert and removes tokens of phones that are gone', () => {
  val('service', `select count(*) from public.emergency_alerts where sender_id = '${A}' and created_at >= now() - interval '10 minutes'`);
  const id = val('service', `insert into public.emergency_alerts (trip_id, sender_id, kind, message, sent_to, no_device) values ('${T}', '${A}', 'lost', '', '{${B}}', '{}') returning id`);
  assert.ok(id.length > 0);
  val('service', `delete from public.push_tokens where token in ('ExponentPushToken[servicetestservicetest]')`);
  assert.equal(count('admin', `select * from public.push_tokens where user_id = '${B}'`), 0);
});
