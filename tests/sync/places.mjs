// Place search rules (supabase/functions/_shared/places.ts).
import assert from 'node:assert/strict';
const P = await import('../../supabase/functions/_shared/places.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };

test('queries are trimmed and tidied; too short, too long, empty and non-text are refused', () => {
  assert.equal(P.cleanQuery('  Wat   Phra  Kaew '), 'Wat Phra Kaew');
  assert.equal(P.cleanQuery('วัดพระแก้ว'), 'วัดพระแก้ว');
  for (const bad of ['', ' ', 'a', '  b  ', 'x'.repeat(121), null, undefined, 42, {}, 'bad\u0000text']) assert.equal(P.cleanQuery(bad), null, String(bad));
  assert.equal(P.cleanQuery('x'.repeat(120)).length, 120);
});
test('language is th or en, anything else becomes en', () => {
  assert.equal(P.cleanLang('th'), 'th'); assert.equal(P.cleanLang('en'), 'en'); assert.equal(P.cleanLang('fr'), 'en'); assert.equal(P.cleanLang(undefined), 'en');
});
test('request body: query, language, page size; the map position only becomes a bias when it is a real position', () => {
  const plain = P.buildSearchBody('cafe', 'th');
  assert.deepEqual(plain, { textQuery: 'cafe', languageCode: 'th', pageSize: 8 });
  const biased = P.buildSearchBody('cafe', 'en', { lat: 13.7, lng: 100.5 });
  assert.deepEqual(biased.locationBias, { circle: { center: { latitude: 13.7, longitude: 100.5 }, radius: 50000 } });
  for (const bad of [{ lat: 91, lng: 0 }, { lat: 0, lng: 181 }, { lat: '13', lng: '100' }, { lat: NaN, lng: 0 }, { lat: 13 }, {}]) assert.equal(P.buildSearchBody('cafe', 'en', bad).locationBias, undefined, JSON.stringify(bad));
});
test('only fields of the Text Search Pro tier are requested (no atmosphere/contact fields that cost more)', () => {
  const pro = new Set(['places.id', 'places.displayName', 'places.formattedAddress', 'places.location']);
  for (const f of P.FIELD_MASK.split(',')) assert.ok(pro.has(f), f);
  assert.ok(!P.FIELD_MASK.includes(' '));
});
test('results: names, addresses and positions are mapped; places without a position are dropped; at most 8', () => {
  const google = { places: [
    { id: 'a', displayName: { text: 'Cafe A', languageCode: 'en' }, formattedAddress: '1 Main St', location: { latitude: 13.1, longitude: 100.2 } },
    { id: 'b', displayName: { text: 'No position' }, formattedAddress: 'x' },
    { id: 'c', formattedAddress: 'Only an address', location: { latitude: 1, longitude: 2 } },
    { id: 'd', displayName: { text: 'Bad' }, location: { latitude: 200, longitude: 2 } },
  ] };
  assert.deepEqual(P.mapPlaces(google), [
    { id: 'a', name: 'Cafe A', address: '1 Main St', lat: 13.1, lng: 100.2 },
    { id: 'c', name: 'Only an address', address: 'Only an address', lat: 1, lng: 2 },
  ]);
  const many = { places: Array.from({ length: 20 }, (_, i) => ({ id: String(i), displayName: { text: `p${i}` }, location: { latitude: 1, longitude: 1 } })) };
  assert.equal(P.mapPlaces(many).length, 8);
  for (const empty of [null, undefined, {}, { places: 'x' }, { places: [] }]) assert.deepEqual(P.mapPlaces(empty), []);
});
test('caps stay inside the free tier', () => {
  assert.ok(P.PLACES_MONTH_CAP < 5000); assert.ok(P.PLACES_DAY_CAP >= 5 && P.PLACES_DAY_CAP * 30 > P.PLACES_DAY_CAP);
});
console.log(`\n${passed} passed`);
