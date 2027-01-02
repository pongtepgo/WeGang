// Emergency button: push tokens, alerts only for trip members, acknowledgements, closing.
import assert from 'node:assert/strict';
import { A, B, C, run, val, count, fails, affected, test } from './lib.mjs';
const T = 'aaaaaaaa-4444-0000-0000-000000000001';
const TOKEN_A = 'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]', TOKEN_B = 'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]';
const alertSql = (sender, kind = 'breakdown', extra = '') => `insert into public.emergency_alerts (trip_id, sender_id, kind, message ${extra ? ',' + extra.split('=')[0] : ''}) values ('${T}', '${sender}', '${kind}', 'help' ${extra ? ',' + extra.split('=')[1] : ''}) returning id`;
val(A, `insert into public.trips (id, name, created_at) values ('${T}', 'Road trip', now())`);
val('admin', `insert into public.trip_members (trip_id, user_id, role) values ('${T}', '${B}', 'member')`);
let alertId;
test('tokens: a phone registers a token; nobody can read the token table; a bad token is refused', () => {
  val(A, `select public.register_push_token('${TOKEN_A}')`);
  assert.equal(val('admin', `select user_id from public.push_tokens where token = '${TOKEN_A}'`), A);
  fails(A, `select * from public.push_tokens`, /permission denied/);
  fails(A, `insert into public.push_tokens (token, user_id) values ('x', '${A}')`, /permission denied/);
  for (const bad of ['short', 'not-an-expo-token-but-long-enough-xxxxxxxx', '']) fails(A, `select public.register_push_token('${bad}')`, /invalid_token/);
  const anon = run('anon', `select public.register_push_token('${TOKEN_B}')`); assert.ok(!anon.ok);
});
test('tokens: the same phone used by another person moves the token; only the owner can remove it', () => {
  val(B, `select public.register_push_token('${TOKEN_A}')`);
  assert.equal(val('admin', `select user_id from public.push_tokens where token = '${TOKEN_A}'`), B);
  val(A, `select public.unregister_push_token('${TOKEN_A}')`);
  assert.equal(count('admin', `select * from public.push_tokens where token = '${TOKEN_A}'`), 1, 'A cannot remove B token');
  val(B, `select public.unregister_push_token('${TOKEN_A}')`);
  assert.equal(count('admin', `select * from public.push_tokens`), 0);
});
test('tokens: at most 10 per person, the newest are kept', () => {
  for (let i = 0; i < 12; i++) val(A, `select public.register_push_token('ExponentPushToken[${String(i).padStart(22, 'x')}]')`);
  assert.equal(count('admin', `select * from public.push_tokens where user_id = '${A}'`), 10);
  val('admin', `delete from public.push_tokens`);
});
test('alerts: people cannot create, change or delete alerts themselves (only the function with the service role can)', () => {
  fails(A, alertSql(A), /permission denied/);
  alertId = val('admin', alertSql(A, 'breakdown', `lat=13.7`)).split('\n')[0];
  fails(A, `update public.emergency_alerts set message = 'x' where id = '${alertId}'`, /permission denied/);
  fails(A, `delete from public.emergency_alerts where id = '${alertId}'`, /permission denied/);
});
test('alerts: members of the trip read them (sender and owner included); outsiders and anon do not', () => {
  assert.equal(count(A, `select * from public.emergency_alerts`), 1);
  assert.equal(count(B, `select * from public.emergency_alerts`), 1);
  assert.equal(count(C, `select * from public.emergency_alerts`), 0);
  const anon = run('anon', `select count(*) from public.emergency_alerts`); assert.ok(!anon.ok || anon.out === '0');
});
test('alerts: the kind, the message length and the coordinates are checked', () => {
  fails('admin', alertSql(A, 'fire'), /emergency_alerts_kind_check/);
  fails('admin', `insert into public.emergency_alerts (trip_id, sender_id, kind, message) values ('${T}', '${A}', 'other', '${'x'.repeat(201)}')`, /message_check/);
  fails('admin', alertSql(A, 'other', 'lat=91'), /lat_check/);
  fails('admin', alertSql(A, 'other', 'lng=181'), /lng_check/);
});
test('acks: a member acknowledges (twice is fine) and every member sees who did; the sender and outsiders cannot add one', () => {
  val(B, `select public.ack_emergency('${alertId}')`); val(B, `select public.ack_emergency('${alertId}')`);
  assert.equal(count(A, `select * from public.emergency_acks where alert_id = '${alertId}'`), 1);
  assert.equal(count(B, `select * from public.emergency_acks`), 1);
  assert.equal(count(C, `select * from public.emergency_acks`), 0, 'outsider sees nothing');
  fails(C, `select public.ack_emergency('${alertId}')`, /not_found/);
  val(A, `select public.ack_emergency('${alertId}')`);
  assert.equal(count('admin', `select * from public.emergency_acks where user_id = '${A}'`), 0, 'the sender does not acknowledge their own alert');
  fails(B, `insert into public.emergency_acks (alert_id, user_id) values ('${alertId}', '${A}')`, /permission denied/);
  fails(A, `select public.ack_emergency(gen_random_uuid())`, /not_found/);
});
test('close: only the sender ends the alert, once', () => {
  fails(B, `select public.close_emergency('${alertId}')`, /not_found/);
  val(A, `select public.close_emergency('${alertId}')`);
  assert.ok(val(B, `select closed_at from public.emergency_alerts where id = '${alertId}'`).length > 0);
  fails(A, `select public.close_emergency('${alertId}')`, /not_found/);
});
test('removed member: someone who left the trip no longer reads its alerts', () => {
  assert.equal(affected('admin', `delete from public.trip_members where trip_id = '${T}' and user_id = '${B}'`), 1);
  assert.equal(count(B, `select * from public.emergency_alerts`), 0);
  assert.equal(count(B, `select * from public.emergency_acks`), 0);
});
