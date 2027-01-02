// Place type rules (src/lib/poi-types.ts).
import assert from 'node:assert/strict';
const T = await import('../../src/lib/poi-types.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };
const custom = (uuid, name, position = 0, nameTh = null, nameEn = null) => ({ uuid, name, nameTh, nameEn, emoji: '🌇', color: '#e8590c', position });

test('the built-in list: cafe, view point, food, temple, rest area, stay, fuel, photo; unique keys, valid colours', () => {
  assert.deepEqual(T.BUILTIN_TYPES.map((b) => b.key), ['cafe', 'viewpoint', 'food', 'temple', 'rest', 'stay', 'fuel', 'photo']);
  assert.equal(new Set(T.BUILTIN_TYPES.map((b) => b.key)).size, T.BUILTIN_TYPES.length);
  for (const b of T.BUILTIN_TYPES) { assert.ok(b.emoji); assert.match(b.color, /^#[0-9a-f]{6}$/); assert.ok(!/^[0-9a-f]{32}$/.test(b.key), 'a key must never look like a custom id'); }
  assert.ok(T.BUILTIN_TYPES.length + T.MAX_CUSTOM_TYPES < 64);
});
test('a place shows its built-in type, its custom type, or "general" when nothing matches', () => {
  const list = [custom('a'.repeat(32), 'Sunset spot')];
  assert.deepEqual(T.resolvePoiType('cafe', list), { kind: 'builtin', key: 'cafe', emoji: '☕', color: '#8d5524' });
  assert.deepEqual(T.resolvePoiType('a'.repeat(32), list), { kind: 'custom', key: 'a'.repeat(32), emoji: '🌇', color: '#e8590c', name: 'Sunset spot', nameTh: null, nameEn: null });
  for (const none of [null, undefined, '', 'unknown', 'b'.repeat(32), 'CAFE']) assert.equal(T.resolvePoiType(none, list).kind, 'general', String(none));
  assert.equal(T.resolvePoiType('a'.repeat(32), []).kind, 'general', 'a deleted custom type falls back to general');
});
test('the form offers general, the visible built-ins, then custom types in order; a hidden type stays if the place uses it', () => {
  const customs = [custom('c'.repeat(32), 'Second', 2), custom('d'.repeat(32), 'First', 1)];
  const all = T.typeChoices({ customs, hidden: [], selected: null });
  assert.deepEqual(all.map((c) => c.value), [null, ...T.BUILTIN_TYPES.map((b) => b.key), 'd'.repeat(32), 'c'.repeat(32)]);
  const hid = T.typeChoices({ customs: [], hidden: ['food', 'fuel'], selected: null });
  assert.ok(!hid.some((c) => c.value === 'food' || c.value === 'fuel'));
  assert.ok(T.typeChoices({ customs: [], hidden: ['food'], selected: 'food' }).some((c) => c.value === 'food'));
});
test('hidden built-ins are read safely from settings', () => {
  assert.deepEqual(T.parseHidden('["food","fuel"]'), ['food', 'fuel']);
  assert.deepEqual(T.parseHidden('["food","nope",3]'), ['food']);
  for (const bad of [null, undefined, '', 'not json', '{}', '"food"']) assert.deepEqual(T.parseHidden(bad), []);
});
test('a custom type needs at least one name (Thai or English), an emoji and a #rrggbb colour', () => {
  const ok = { nameTh: 'จุดชมพระอาทิตย์ตก', nameEn: 'Sunset', emoji: '🌇', color: '#e8590c' };
  assert.equal(T.validateType(ok), null);
  assert.equal(T.validateType({ ...ok, nameTh: '' }), null, 'English only is fine'); assert.equal(T.validateType({ ...ok, nameEn: '  ' }), null, 'Thai only is fine');
  assert.equal(T.validateType({ ...ok, nameTh: ' ', nameEn: '' }), 'name', 'both empty');
  assert.equal(T.validateType({ ...ok, nameTh: 'x'.repeat(41) }), 'name'); assert.equal(T.validateType({ ...ok, nameEn: 'x'.repeat(41) }), 'name');
  assert.equal(T.validateType({ ...ok, emoji: '' }), 'emoji'); assert.equal(T.validateType({ ...ok, emoji: 'x'.repeat(17) }), 'emoji');
  assert.equal(T.validateType({ ...ok, emoji: '👨‍👩‍👧‍👦' }), null, 'a family emoji is one emoji made of several characters');
  for (const c of ['red', '#12345', '#12345g', '', '123456']) assert.equal(T.validateType({ ...ok, color: c }), 'color', c);
});
test('the name shown follows the language of the screen; the other language fills in; `name` is the last resort', () => {
  const both = { name: 'ไทย', nameTh: 'ไทย', nameEn: 'English' };
  assert.equal(T.customTypeName(both, 'th'), 'ไทย'); assert.equal(T.customTypeName(both, 'en'), 'English');
  assert.equal(T.customTypeName({ ...both, nameTh: null }, 'th'), 'English'); assert.equal(T.customTypeName({ ...both, nameEn: null }, 'en'), 'ไทย');
  assert.equal(T.customTypeName({ name: 'Old', nameTh: null, nameEn: null }, 'th'), 'Old');
  assert.equal(T.customTypeName({ name: 'x', nameTh: '  ', nameEn: 'English' }, 'th'), 'English', 'blank counts as empty');
  assert.equal(T.primaryTypeName(' ไทย ', 'English'), 'ไทย'); assert.equal(T.primaryTypeName('', ' English '), 'English');
  assert.deepEqual(T.splitLegacyName('จุดชมวิว'), { nameTh: 'จุดชมวิว', nameEn: null });
  assert.deepEqual(T.splitLegacyName('Sunset spot'), { nameTh: null, nameEn: 'Sunset spot' });
  assert.deepEqual(T.splitLegacyName('Wat วัด'), { nameTh: 'Wat วัด', nameEn: null });
});
test('next position, palette and emoji choices', () => {
  assert.equal(T.nextTypePosition([]), 0); assert.equal(T.nextTypePosition([{ position: 0 }, { position: 4 }]), 5);
  for (const c of T.TYPE_COLORS) assert.match(c, /^#[0-9a-f]{6}$/);
  assert.equal(new Set(T.EMOJI_CHOICES).size, T.EMOJI_CHOICES.length);
});
console.log(`\n${passed} passed`);
