// Emergency rules: the Edge Function's shared logic (supabase/functions/_shared/emergency.ts) and the app's copy (src/lib/emergency.ts).
import assert from 'node:assert/strict';
const E = await import('../../supabase/functions/_shared/emergency.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };
const TRIP = 'aaaaaaaa-4444-0000-0000-000000000001';
const ok = (b) => { const r = E.parseEmergencyInput(b); assert.ok(r.ok, JSON.stringify(r)); return r.value; };
const bad = (b) => { const r = E.parseEmergencyInput(b); assert.ok(!r.ok, 'should be refused: ' + JSON.stringify(b)); return r.error; };
test('a request needs a trip id and a known kind; message and location are optional', () => {
  assert.deepEqual(ok({ tripId: TRIP.toUpperCase(), kind: 'lost' }), { tripId: TRIP, kind: 'lost', message: '', lat: null, lng: null });
  assert.deepEqual(ok({ tripId: TRIP, kind: 'sick', message: '  my   leg ', lat: 13.7, lng: 100.5 }), { tripId: TRIP, kind: 'sick', message: 'my leg', lat: 13.7, lng: 100.5 });
  assert.equal(bad(null), 'bad_request'); assert.equal(bad('x'), 'bad_request');
  assert.equal(bad({ kind: 'lost' }), 'bad_trip'); assert.equal(bad({ tripId: 'nope', kind: 'lost' }), 'bad_trip');
  assert.equal(bad({ tripId: TRIP, kind: 'fire' }), 'bad_kind'); assert.equal(bad({ tripId: TRIP }), 'bad_kind');
});
test('the message is at most 200 characters; the location is both numbers in range or nothing', () => {
  ok({ tripId: TRIP, kind: 'other', message: 'x'.repeat(200) });
  assert.equal(bad({ tripId: TRIP, kind: 'other', message: 'x'.repeat(201) }), 'bad_message');
  assert.equal(bad({ tripId: TRIP, kind: 'other', message: 5 }), 'bad_message');
  for (const loc of [{ lat: 13.7 }, { lng: 100 }, { lat: '13', lng: '100' }, { lat: 91, lng: 0 }, { lat: 0, lng: 181 }, { lat: NaN, lng: 1 }]) assert.equal(bad({ tripId: TRIP, kind: 'other', ...loc }), 'bad_location', JSON.stringify(loc));
  assert.equal(ok({ tripId: TRIP, kind: 'other', lat: null, lng: null }).lat, null);
});
test('the push is high priority on the emergency channel, one per phone, with the alert id to open', () => {
  const msgs = E.buildPushMessages(['ExponentPushToken[a]', 'ExponentPushToken[b]'], { alertId: 'al1', tripId: TRIP, senderName: 'Pong', kind: 'breakdown', message: 'tyre', tripName: 'Road trip' });
  assert.equal(msgs.length, 2); assert.deepEqual(msgs.map((m) => m.to), ['ExponentPushToken[a]', 'ExponentPushToken[b]']);
  for (const m of msgs) { assert.equal(m.priority, 'high'); assert.equal(m.channelId, 'emergency'); assert.equal(m.sound, 'default'); assert.ok(m.ttl > 0); assert.deepEqual(m.data, { type: 'emergency', alertId: 'al1', tripId: TRIP }); }
  assert.match(msgs[0].title, /Pong/); assert.match(msgs[0].body, /Road trip/); assert.match(msgs[0].body, /tyre/); assert.match(msgs[0].body, /Breakdown/);
  assert.equal(E.buildPushMessages([], { alertId: 'a', tripId: TRIP, senderName: 'x', kind: 'lost', message: '', tripName: '' }).length, 0);
  assert.match(E.buildPushMessages(['t'], { alertId: 'a', tripId: TRIP, senderName: '  ', kind: 'lost', message: '', tripName: '' })[0].title, /WeGang/, 'a missing name does not leave a blank title');
});
test('tickets: accepted phones are counted; phones that are gone are reported to delete; the rest are failures', () => {
  const r = E.classifyTickets(['a', 'b', 'c', 'd'], [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }, { status: 'error', details: { error: 'MessageRateExceeded' } }, undefined]);
  assert.deepEqual(r, { accepted: ['a'], gone: ['b'], failed: 2 });
  assert.deepEqual(E.classifyTickets(['a'], undefined), { accepted: [], gone: [], failed: 1 }, 'an unreadable answer counts as failed, not as sent');
});
test('batches are at most 100; the rate limit is 5 per 10 minutes', () => {
  assert.deepEqual(E.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]); assert.deepEqual(E.chunk([], 100), []);
  assert.equal(E.EXPO_BATCH, 100); assert.equal(E.RATE_LIMIT, 5); assert.equal(E.RATE_WINDOW_MS, 600000);
});
const A = await import('../../src/lib/emergency.ts');
test('the app and the server agree on the kinds and the message limit', () => {
  assert.deepEqual([...A.EMERGENCY_KINDS], [...E.EMERGENCY_KINDS]); assert.equal(A.MESSAGE_MAX, E.MESSAGE_MAX);
});
test('ids: a local 32-character id becomes a dashed server uuid; anything else is left alone', () => {
  assert.equal(A.dashUuid('AAAAAAAA444400000000000000000001'), TRIP); assert.equal(A.dashUuid(TRIP), TRIP); assert.equal(A.dashUuid('abc'), 'abc');
});
test('the button needs a 2 second hold and gives 5 seconds to cancel', () => { assert.equal(A.HOLD_MS, 2000); assert.equal(A.COUNTDOWN_SECONDS, 5); });
test('an alert is active until it is closed or 24 hours old', () => {
  const now = Date.parse('2027-01-10T12:00:00Z');
  assert.ok(A.isActive({ created_at: '2027-01-10T11:00:00Z', closed_at: null }, now));
  assert.ok(!A.isActive({ created_at: '2027-01-10T11:00:00Z', closed_at: '2027-01-10T11:30:00Z' }, now));
  assert.ok(!A.isActive({ created_at: '2027-01-09T11:59:00Z', closed_at: null }, now));
});
test('who was told: the sender first, then who saw it, who was sent a push, who has no phone set up, who joined later', () => {
  const alert = { sender_id: 's', sent_to: ['a', 'b'], no_device: ['c'] };
  assert.deepEqual(A.memberStatuses(alert, ['c', 'b', 'a', 's', 'late'], ['a']).map((m) => `${m.userId}:${m.status}`), ['s:sender', 'a:acked', 'b:sent', 'c:no_device', 'late:unknown']);
  assert.equal(A.memberStatuses(alert, ['s'], ['s'])[0].status, 'sender');
});
test('errors from the function become the right message; network problems read as offline', () => {
  assert.equal(A.sendErrorKind({ error: 'not_a_member' }), 'not_a_member'); assert.equal(A.sendErrorKind({ error: 'too_many' }), 'too_many');
  assert.equal(A.sendErrorKind({ error: 'server_error' }), 'generic'); assert.equal(A.sendErrorKind(null), 'generic'); assert.equal(A.sendErrorKind({ code: 'offline' }), 'offline');
});
test('the map link opens the position', () => { assert.equal(A.mapsUrl(13.7, 100.5), 'https://www.google.com/maps/search/?api=1&query=13.7,100.5'); });
test('the emergency numbers in the app are 191 (police) and 1669 (medical)', () => { assert.deepEqual({ ...A.EMERGENCY_NUMBERS }, { police: '191', medical: '1669' }); });
console.log(`\n${passed} passed`);
