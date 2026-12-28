// Trip plan rules (src/lib/plan.ts).
import assert from 'node:assert/strict';
const P = await import('../../src/lib/plan.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };
const stops = (...pos) => pos.map((position, i) => ({ id: i + 1, position, lat: 13 + i * 0.01, lng: 100, done_at: null }));

test('every kind has a symbol and a colour; unknown kinds are not accepted', () => {
  assert.equal(P.PLAN_KINDS.length, 7);
  for (const k of P.PLAN_KINDS) { assert.ok(P.PLAN_KIND_STYLE[k].emoji); assert.match(P.PLAN_KIND_STYLE[k].color, /^#[0-9a-f]{6}$/); assert.ok(P.isPlanKind(k)); }
  for (const bad of ['beach', '', null, undefined, 3]) assert.equal(P.isPlanKind(bad), false);
});
test('order: sorted by position, next position is after the last one', () => {
  const s = stops(2, 0, 1);
  assert.deepEqual(P.sortStops(s).map((x) => x.id), [2, 3, 1]);
  assert.deepEqual(s.map((x) => x.id), [1, 2, 3], 'the input is not changed');
  assert.equal(P.nextPosition([]), 0); assert.equal(P.nextPosition(s), 3); assert.equal(P.nextPosition(stops(0, 5)), 6);
});
test('moving a stop swaps it with its neighbour; nothing happens at the ends', () => {
  const s = stops(0, 1, 2);
  assert.deepEqual(P.swapPositions(s, 2, -1), [{ id: 2, position: 0 }, { id: 1, position: 1 }]);
  assert.deepEqual(P.swapPositions(s, 2, 1), [{ id: 2, position: 2 }, { id: 3, position: 1 }]);
  assert.equal(P.swapPositions(s, 1, -1), null); assert.equal(P.swapPositions(s, 3, 1), null); assert.equal(P.swapPositions(s, 99, 1), null);
  assert.deepEqual(P.swapPositions(stops(0, 5, 9), 3, -1), [{ id: 3, position: 5 }, { id: 2, position: 9 }], 'gaps in positions are fine');
});
test('after a delete the positions are packed again, only changed ones are returned', () => {
  assert.deepEqual(P.repack(stops(0, 1, 2)), []);
  assert.deepEqual(P.repack(stops(0, 2, 3)), [{ id: 2, position: 1 }, { id: 3, position: 2 }]);
  assert.deepEqual(P.repack([]), []);
});
test('progress and the next stop to reach', () => {
  const s = stops(0, 1, 2); s[0].done_at = 1; s[2].done_at = 2;
  assert.deepEqual(P.planProgress(s), { total: 3, done: 2 });
  assert.equal(P.nextStop(s).id, 2);
  s[1].done_at = 3; assert.equal(P.nextStop(s), null); assert.equal(P.nextStop([]), null);
});
test('planned distance is the straight line from stop to stop in plan order', () => {
  const s = [{ position: 1, lat: 13.01, lng: 100 }, { position: 0, lat: 13, lng: 100 }, { position: 2, lat: 13.02, lng: 100 }];
  assert.ok(Math.abs(P.plannedDistance(s) - 2224) < 5);
  assert.equal(P.plannedDistance([]), 0); assert.equal(P.plannedDistance(s.slice(0, 1)), 0);
});
test('navigation link opens directions to the stop', () => {
  assert.equal(P.directionsUrl(13.7563, 100.5018), 'https://www.google.com/maps/dir/?api=1&destination=13.756300,100.501800&travelmode=driving');
});
test('a stop needs a title, a known kind and a real position', () => {
  const ok = { title: 'Cafe', kind: 'poi', lat: 13, lng: 100 };
  assert.equal(P.validateStop(ok), null);
  assert.equal(P.validateStop({ ...ok, title: '   ' }), 'title'); assert.equal(P.validateStop({ ...ok, title: 'x'.repeat(121) }), 'title');
  assert.equal(P.validateStop({ ...ok, kind: 'beach' }), 'kind');
  for (const bad of [{ lat: 91 }, { lng: -181 }, { lat: NaN }, { lat: '13' }, { lat: undefined }]) assert.equal(P.validateStop({ ...ok, ...bad }), 'location', JSON.stringify(bad));
});
test('date picker: a window of days, local time, minutes in steps', () => {
  const now = new Date(2026, 11, 28, 15, 47).getTime();
  const days = P.dayOptions(now);
  assert.equal(days.length, 2 + 365 + 1);
  assert.equal(new Date(days[0]).getDate(), 26); assert.equal(new Date(days[2]).getDate(), 28);
  for (const d of days.slice(0, 40)) { const x = new Date(d); assert.equal(x.getHours(), 0); }
  assert.equal(P.startOfDay(now), days[2]);
  const t = P.combineDateTime(days[3], 9, 30); const x = new Date(t);
  assert.deepEqual([x.getFullYear(), x.getMonth(), x.getDate(), x.getHours(), x.getMinutes()], [2026, 11, 29, 9, 30]);
  assert.equal(new Date(P.roundToStep(new Date(2026, 11, 28, 15, 47).getTime())).getMinutes(), 45);
  assert.equal(new Date(P.roundToStep(new Date(2026, 11, 28, 15, 48).getTime())).getMinutes(), 50);
});
console.log(`\n${passed} passed`);
