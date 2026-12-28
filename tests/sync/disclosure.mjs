// Google Play: background location may only be asked after a prominent in-app disclosure.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const { en } = await import('../../src/i18n/en.ts');
const { th } = await import('../../src/i18n/th.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(p) ? [p] : []; });
const files = walk(SRC);

test('only src/lib/disclosure.ts asks for background location, so nothing can skip the disclosure', () => {
  const askers = files.filter((f) => readFileSync(f, 'utf8').includes('requestBackgroundPermissionsAsync'));
  assert.deepEqual(askers.map((f) => f.slice(SRC.length)), ['lib/disclosure.ts']);
});
test('the disclosure is shown before the system prompt and cannot be dismissed by tapping outside', () => {
  const src = readFileSync(join(SRC, 'lib/disclosure.ts'), 'utf8');
  assert.ok(src.indexOf('askDisclosure(t)') < src.indexOf('Location.requestBackgroundPermissionsAsync()'), 'disclosure first');
  assert.match(src, /cancelable: false/);
  assert.match(src, /if \(!\(await askDisclosure\(t\)\)\) return false;/, 'declining stops here');
});
test('both screens that start background location go through the disclosure', () => {
  const trip = readFileSync(join(SRC, 'app/trip/[id]/index.tsx'), 'utf8');
  assert.equal((trip.match(/requestBackgroundWithDisclosure\(t\)/g) ?? []).length, 2); // recording and "also when closed"
  assert.ok(trip.indexOf('requestBackgroundWithDisclosure(t); // disclosure first') < trip.indexOf('await startRecording('));
});
test('English disclosure has what Google requires: location, when the app is closed, the features, no ads', () => {
  const body = en['disclosure.body'];
  assert.match(body, /location data/i); assert.match(body, /even when the app is closed or not in use/i);
  assert.match(body, /record your trip route/i); assert.match(body, /share your live location/i);
  assert.match(body, /not used for advertising/i); assert.match(body, /Allow all the time/);
  assert.ok(en['disclosure.accept'] && en['disclosure.decline'] && en['disclosure.title']);
});
test('Thai disclosure exists, names the features and says it also works when the app is closed', () => {
  const body = th['disclosure.body'];
  assert.match(body, /ตำแหน่ง/); assert.match(body, /ปิดแอป/); assert.match(body, /บันทึกเส้นทาง/); assert.match(body, /แชร์ตำแหน่งสด/); assert.match(body, /ไม่ใช้เพื่อการโฆษณา/);
  assert.ok(th['disclosure.accept'] && th['disclosure.decline'] && th['disclosure.title']);
});
console.log(`\n${passed} passed`);
