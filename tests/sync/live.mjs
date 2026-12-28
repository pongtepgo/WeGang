// Rules for live location sharing (src/live/logic.ts).
import assert from 'node:assert/strict';
import './hooks.mjs';
const L = await import('../../src/live/logic.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };
const MIN = 60_000, HOUR = 60 * MIN, T0 = 1_800_000_000_000;
const fix = (timestamp, accuracy = 10) => ({ timestamp, coords: { latitude: 13, longitude: 100, accuracy, heading: null, speed: null } });

test('freshness: up to 10 min normal, then faded, hidden after 24 h', () => {
  assert.equal(L.freshness(T0, T0), 'fresh');
  assert.equal(L.freshness(T0, T0 + 10 * MIN), 'fresh');
  assert.equal(L.freshness(T0, T0 + 10 * MIN + 1), 'stale');
  assert.equal(L.freshness(T0, T0 + 24 * HOUR), 'stale');
  assert.equal(L.freshness(T0, T0 + 24 * HOUR + 1), 'hidden');
});
test('sending: first fix always, then about every 30 s; a clock jump backwards does not block it', () => {
  assert.equal(L.shouldSend(null, T0), true);
  assert.equal(L.shouldSend(T0, T0 + 10_000), false);
  assert.equal(L.shouldSend(T0, T0 + 28_000), true); // fixes arrive a little early
  assert.equal(L.shouldSend(T0, T0 + 30_000), true);
  assert.equal(L.shouldSend(T0, T0 - HOUR), true);
});
test('sharing ends by itself after 12 hours', () => {
  assert.equal(L.isExpired(T0, T0 + 12 * HOUR - 1), false);
  assert.equal(L.isExpired(T0, T0 + 12 * HOUR), true);
});
test('the newest accurate-enough fix is sent; inaccurate ones are dropped', () => {
  assert.equal(L.pickFix([fix(1), fix(3), fix(2)]).timestamp, 3);
  assert.equal(L.pickFix([fix(1), fix(3, 500)]).timestamp, 1);
  assert.equal(L.pickFix([fix(1, 201)]), null);
  assert.equal(L.pickFix([{ ...fix(4), coords: { ...fix(4).coords, accuracy: null } }]).timestamp, 4);
  assert.equal(L.pickFix([]), null);
});
test('auto-start only for a synced group trip, signed in, not opted out, nothing else shared, permission already given', () => {
  const ok = { signedIn: true, isGroup: true, onServer: true, accessLost: false, sharingTripUuid: null, optedOut: false, foregroundGranted: true };
  assert.equal(L.shouldAutoStart(ok), true);
  for (const [k, v] of [['signedIn', false], ['isGroup', false], ['onServer', false], ['accessLost', true], ['sharingTripUuid', 'abc'], ['optedOut', true], ['foregroundGranted', false]]) {
    assert.equal(L.shouldAutoStart({ ...ok, [k]: v }), false, k);
  }
});
test('age label: now, minutes, hours', () => {
  assert.deepEqual(L.ageParts(T0, T0 + 30_000), { unit: 'now', n: 0 });
  assert.deepEqual(L.ageParts(T0, T0 + 5 * MIN), { unit: 'min', n: 5 });
  assert.deepEqual(L.ageParts(T0, T0 + 3 * HOUR + 5 * MIN), { unit: 'hour', n: 3 });
  assert.deepEqual(L.ageParts(T0 + MIN, T0), { unit: 'now', n: 0 });
});
console.log(`\n${passed} passed`);
