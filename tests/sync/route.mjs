// Route trimming/simplifying used by the public share link (supabase/functions/_shared/route.ts).
import assert from 'node:assert/strict';
const R = await import('../../supabase/functions/_shared/route.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };
// ~11.1 m per 0.0001 degree of latitude
const line = (by, session, n, stepDeg = 0.0001, lat0 = 13) => Array.from({ length: n }, (_, i) => [by, session, 1000 + i * 1000, lat0 + i * stepDeg, 100]);

test('distance helper is in metres', () => {
  assert.ok(Math.abs(R.haversine(13, 100, 13.001, 100) - 111.2) < 1);
});
test('sessions are split per person and session and sorted by time', () => {
  const pts = [[1, 1, 3, 0, 0], [2, 1, 1, 0, 0], [1, 1, 1, 0, 0], [1, 2, 1, 0, 0]];
  const g = R.groupSessions(pts);
  assert.equal(g.length, 3);
  assert.deepEqual(g.find((s) => s[0][0] === 1 && s[0][1] === 1).map((p) => p[2]), [1, 3]);
});
test('trimming hides the first and last 300 m around the start and end points', () => {
  const s = line(1, 1, 101); // 0 .. ~1112 m north
  const t = R.trimSessionEnds(s);
  assert.ok(R.haversine(s[0][3], s[0][4], t[0][3], t[0][4]) >= 300);
  const last = s[s.length - 1], tl = t[t.length - 1];
  assert.ok(R.haversine(last[3], last[4], tl[3], tl[4]) >= 300);
  assert.ok(t.length < s.length && t.length > 30);
});
test('a session that never leaves the 300 m circle is hidden entirely (e.g. a walk around the hotel)', () => {
  assert.deepEqual(R.trimSessionEnds(line(1, 1, 20)), []); // ~210 m
  assert.deepEqual(R.publicRoutes(line(1, 1, 20), true), []);
  assert.equal(R.publicRoutes(line(1, 1, 20), false).length, 1);
});
test('a round trip that ends where it started keeps the middle only', () => {
  const out = line(1, 1, 60); const back = out.slice(0, -1).reverse().map((p, i) => [1, 1, 100000 + i * 1000, p[3], p[4]]);
  const t = R.trimSessionEnds([...out, ...back]);
  for (const p of t) assert.ok(R.haversine(13, 100, p[3], p[4]) >= 300);
});
test('simplifying drops points closer than 10 m but keeps first and last', () => {
  const s = line(1, 1, 50, 0.00002); // ~2.2 m apart, ~109 m total
  const t = R.simplifySession(s);
  assert.deepEqual(t[0], s[0]); assert.deepEqual(t[t.length - 1], s[s.length - 1]);
  assert.ok(t.length < 15 && t.length > 8, String(t.length));
  for (let i = 1; i < t.length - 1; i++) assert.ok(R.haversine(t[i - 1][3], t[i - 1][4], t[i][3], t[i][4]) >= 10);
});
console.log(`\n${passed} passed`);
