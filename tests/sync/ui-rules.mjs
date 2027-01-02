// Rules that keep known Android UI traps out of the app.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 6).join('\n     ')); process.exitCode = 1; } };
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(p) ? [p] : []; });

/** Every Alert.alert(...) call with its source text. */
function alertCalls(file) {
  const s = readFileSync(file, 'utf8'); const out = [];
  for (const m of s.matchAll(/Alert\.alert\(/g)) {
    let i = m.index + m[0].length, depth = 1;
    while (depth && i < s.length) { const c = s[i++]; depth += (c === '(') - (c === ')'); }
    out.push({ line: s.slice(0, m.index).split('\n').length, text: s.slice(m.index, i) });
  }
  return out;
}

test('no Alert has more than 3 buttons: Android shows at most 3 and silently drops the rest (use ActionSheet)', () => {
  const bad = [];
  for (const f of walk(SRC)) for (const c of alertCalls(f)) { const n = (c.text.match(/\btext:/g) ?? []).length; if (n > 3) bad.push(`${f.slice(SRC.length)}:${c.line} has ${n} buttons`); }
  assert.deepEqual(bad, []);
});
test('the trip menu is a sheet that can be closed (backdrop, Cancel row, Back button)', () => {
  const sheet = readFileSync(join(SRC, 'components/ActionSheet.tsx'), 'utf8');
  assert.match(sheet, /onRequestClose=\{onClose\}/); assert.match(sheet, /style=\{styles\.backdrop\} onPress=\{onClose\}/); assert.match(sheet, /common\.cancel/);
  const trip = readFileSync(join(SRC, 'app/trip/[id]/index.tsx'), 'utf8');
  assert.match(trip, /<ActionSheet visible=\{menuOpen\}/);
});
test('the trip screen scrolls as one list: the buttons above the timeline are its header, not a fixed block', () => {
  const trip = readFileSync(join(SRC, 'app/trip/[id]/index.tsx'), 'utf8');
  const list = trip.indexOf('<FlatList\n          ListHeaderComponent');
  assert.ok(list > 0, 'the timeline list has a header');
  assert.ok(trip.indexOf("styles.section}>{t('trip.timeline')}") > list, 'the timeline title is inside that header');
  assert.ok(trip.indexOf('toggleRecording}') > list && trip.indexOf('toggleRecording}') < trip.indexOf('data={timeline}'), 'the record button scrolls with the list');
  assert.equal((trip.match(/<FlatList/g) ?? []).length, 1, 'one vertical list only (nested lists cannot scroll on Android)');
});
test('calling 191 / 1669 always asks first: only EmergencyCallButtons opens tel: links, and it confirms before dialing', () => {
  const bad = walk(SRC).filter((f) => !f.endsWith('components/EmergencyCallButtons.tsx') && /tel:/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(SRC.length));
  assert.deepEqual(bad, []);
  const c = readFileSync(join(SRC, 'components/EmergencyCallButtons.tsx'), 'utf8');
  assert.ok(c.indexOf('Alert.alert(') >= 0 && c.indexOf('Alert.alert(') < c.indexOf('tel:'), 'the dial happens inside the confirm');
  assert.match(c, /common\.cancel/);
});
console.log(`\n${passed} passed`);
