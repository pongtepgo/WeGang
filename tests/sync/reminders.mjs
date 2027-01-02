// Departure reminder rules (src/lib/reminders.ts).
import assert from 'node:assert/strict';
const R = await import('../../src/lib/reminders.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };
test('offsets are read from text or the server array: valid whole minutes, no duplicates, longest first, at most 8', () => {
  assert.deepEqual(R.parseOffsets('10,1440,60,60'), [1440, 60, 10]);
  assert.deepEqual(R.parseOffsets([30, 1440]), [1440, 30]);
  for (const none of ['', null, undefined, ',,', 'abc', '0', '-5', '20161', '1.5']) assert.deepEqual(R.parseOffsets(none), [], String(none));
  assert.deepEqual(R.parseOffsets('5,x,20160,0'), [20160, 5]);
  assert.equal(R.parseOffsets(Array.from({ length: 12 }, (_, i) => i + 1)).length, 8);
  assert.equal(R.serializeOffsets([10, 1440]), '1440,10');
  assert.equal(R.serializeOffsets([]), '');
});
test('the choices offered are 1 day, 3 h, 1 h, 30 min, 10 min and all are valid', () => {
  assert.deepEqual([...R.REMINDER_PRESETS], [1440, 180, 60, 30, 10]);
  assert.deepEqual(R.parseOffsets([...R.REMINDER_PRESETS]), [1440, 180, 60, 30, 10]);
});
test('only reminders still in the future are planned; no departure time or a past departure plans nothing', () => {
  const now = Date.UTC(2027, 0, 9, 12, 0); const dep = Date.UTC(2027, 0, 10, 2, 0); // 14 hours later
  assert.deepEqual(R.plannedReminders(dep, [1440, 180, 60, 10], now), [
    { offset: 180, fireAt: dep - 180 * 60_000 }, { offset: 60, fireAt: dep - 60 * 60_000 }, { offset: 10, fireAt: dep - 10 * 60_000 },
  ]);
  assert.deepEqual(R.plannedReminders(null, [60], now), []);
  assert.deepEqual(R.plannedReminders(now - 1, [60], now), []);
  assert.deepEqual(R.plannedReminders(now, [60], now), []);
  assert.deepEqual(R.plannedReminders(dep, [], now), []);
  assert.deepEqual(R.plannedReminders(now + 60_000, [1, 10], now), [], 'a reminder exactly at, or before, now is dropped');
});
test('an offset is shown in days, hours or minutes', () => {
  assert.deepEqual(R.offsetParts(1440), { unit: 'd', n: 1 }); assert.deepEqual(R.offsetParts(2880), { unit: 'd', n: 2 });
  assert.deepEqual(R.offsetParts(180), { unit: 'h', n: 3 }); assert.deepEqual(R.offsetParts(90), { unit: 'm', n: 90 }); assert.deepEqual(R.offsetParts(10), { unit: 'm', n: 10 });
});
test('reminder ids name the trip and the offset, so they can be found and replaced', () => {
  assert.equal(R.reminderId('abc', 60), 'depart:abc:60'); assert.ok(R.isReminderId('depart:abc:60')); assert.ok(!R.isReminderId('other'));
});
console.log(`\n${passed} passed`);
