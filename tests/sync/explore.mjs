// Explore useful places rules (src/lib/explore.ts).
import assert from 'node:assert/strict';
const X = await import('../../src/lib/explore.ts');
let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };
const input = (over = {}) => ({ categoryId: 'c1', nameTh: 'โรงพยาบาล', nameEn: '', lat: null, lng: null, phones: [], address: '', hours: '', url: '', note: '', verifiedAt: '', ...over });
const place = (over = {}) => ({ id: 'p', category_id: 'c1', name_th: null, name_en: 'X', lat: null, lng: null, phones: [], address: '', hours: '', url: null, note: '', verified_at: null, published: true, source: 'admin', updated_at: '2027-01-01T00:00:00Z', ...over });
test('a place needs a category and a name in at least one language; spaces are tidied', () => {
  const r = X.validatePlace(input({ nameTh: '  รพ.   ทดสอบ ', nameEn: ' ' })); assert.ok(r.ok); assert.equal(r.row.name_th, 'รพ. ทดสอบ'); assert.equal(r.row.name_en, null);
  assert.equal(X.validatePlace(input({ categoryId: '' })).error, 'category');
  assert.equal(X.validatePlace(input({ nameTh: ' ', nameEn: '' })).error, 'name');
  assert.equal(X.validatePlace(input({ nameEn: 'x'.repeat(121) })).error, 'length');
});
test('the location is both coordinates in range or none (a national number has none)', () => {
  assert.ok(X.validatePlace(input({ lat: 13.7, lng: 100.5 })).ok);
  assert.ok(X.validatePlace(input()).ok);
  for (const bad of [{ lat: 13 }, { lng: 100 }, { lat: 91, lng: 0 }, { lat: 0, lng: 181 }, { lat: NaN, lng: 1 }]) assert.equal(X.validatePlace(input(bad)).error, 'location', JSON.stringify(bad));
});
test('phones: up to 5, digits with an optional +, spaces or dashes; the same rule as the database', () => {
  const ok = X.validatePlace(input({ phones: ['1669', ' 02-123 4567 ', '+66 36 123 456', ''] })); assert.ok(ok.ok); assert.deepEqual(ok.row.phones, ['1669', '02-123 4567', '+66 36 123 456']);
  for (const bad of [['12'], ['abc'], ['1669x'], ['--12'], ['1', '2', '3', '4', '5', '6'].map((n) => '10' + n)]) assert.equal(X.validatePlace(input({ phones: bad })).error, 'phones', JSON.stringify(bad));
  assert.equal(X.dialString('+66 36-123 456'), '+6636123456');
});
test('links must be https; long texts and bad dates are refused', () => {
  assert.ok(X.validatePlace(input({ url: 'https://example.org/a' })).ok);
  for (const bad of ['http://x.org', 'javascript:alert(1)', 'https://a b']) assert.equal(X.validatePlace(input({ url: bad })).error, 'url', bad);
  assert.equal(X.validatePlace(input({ note: 'n'.repeat(501) })).error, 'length');
  assert.equal(X.validatePlace(input({ verifiedAt: '2/1/2027' })).error, 'verified');
  assert.equal(X.validatePlace(input({ verifiedAt: '2027-01-02' })).row.verified_at, '2027-01-02');
});
test('names follow the screen language and fall back to the other one', () => {
  assert.equal(X.placeName({ name_th: 'ไทย', name_en: 'Eng' }, 'th'), 'ไทย'); assert.equal(X.placeName({ name_th: 'ไทย', name_en: 'Eng' }, 'en'), 'Eng');
  assert.equal(X.placeName({ name_th: null, name_en: 'Eng' }, 'th'), 'Eng'); assert.equal(X.placeName({ name_th: 'ไทย', name_en: null }, 'en'), 'ไทย');
});
test('the list: only published, by category and search (either language, phone, address); numbers without location first, then nearest', () => {
  const here = { lat: 13.75, lng: 100.5 };
  const places = [
    place({ id: 'far', name_en: 'Far', lat: 18.8, lng: 98.9 }),
    place({ id: 'near', name_en: 'Near', lat: 13.76, lng: 100.5 }),
    place({ id: 'num', name_th: 'เบอร์ฉุกเฉิน', name_en: null, phones: ['1669'] }),
    place({ id: 'draft', name_en: 'Draft', published: false }),
    place({ id: 'other', category_id: 'c2', name_en: 'Other', lat: 13.75, lng: 100.5 }),
  ];
  assert.deepEqual(X.listPlaces(places, { categoryId: 'c1', query: '', here, lang: 'en' }).map((p) => p.id), ['num', 'near', 'far']);
  assert.deepEqual(X.listPlaces(places, { categoryId: null, query: '', here, lang: 'en' }).map((p) => p.id), ['num', 'other', 'near', 'far']);
  assert.deepEqual(X.listPlaces(places, { categoryId: null, query: '1669', here, lang: 'en' }).map((p) => p.id), ['num']);
  assert.deepEqual(X.listPlaces(places, { categoryId: null, query: 'เบอร์', here: null, lang: 'en' }).map((p) => p.id), ['num']);
  const noHere = X.listPlaces(places, { categoryId: 'c1', query: '', here: null, lang: 'en' });
  assert.deepEqual(noHere.map((p) => p.id), ['num', 'far', 'near'], 'without my position: by name'); assert.ok(noHere.every((p) => p.distance === null));
  const near = X.listPlaces(places, { categoryId: 'c1', query: 'near', here, lang: 'en' })[0]; assert.ok(near.distance > 1000 && near.distance < 1200);
});
test('share text has the name, phones, address and a map link', () => {
  assert.equal(X.shareText(place({ name_en: 'Garage', phones: ['02-1'], address: 'Road 1', lat: 13.7, lng: 100.5 }), 'en'), 'Garage\n02-1\nRoad 1\nhttps://www.google.com/maps/search/?api=1&query=13.7,100.5');
  assert.equal(X.shareText(place({ name_th: 'เบอร์', name_en: null }), 'th'), 'เบอร์');
});
test('the copy on the phone: unreadable means none; older than 6 hours is fetched again', () => {
  assert.equal(X.parseCache(null), null); assert.equal(X.parseCache('{bad'), null); assert.equal(X.parseCache('{"fetchedAt":"x","categories":[],"places":[]}'), null);
  const c = X.parseCache(JSON.stringify({ fetchedAt: 1000, categories: [], places: [] })); assert.equal(c.fetchedAt, 1000);
  assert.ok(!X.cacheIsStale(c, 1000 + 6 * 3600_000)); assert.ok(X.cacheIsStale(c, 1001 + 6 * 3600_000)); assert.ok(X.cacheIsStale(null, 0));
});
test('OpenStreetMap search: one request URL per press, Thai results, names, extra tags and details asked for', () => {
  const u = new URL(X.nominatimSearchUrl('https://nominatim.openstreetmap.org/', '  รพ. สระบุรี ', 'th'));
  assert.equal(u.origin + u.pathname, 'https://nominatim.openstreetmap.org/search');
  assert.equal(u.searchParams.get('q'), 'รพ. สระบุรี'); assert.equal(u.searchParams.get('countrycodes'), 'th'); assert.equal(u.searchParams.get('format'), 'jsonv2');
  assert.equal(u.searchParams.get('namedetails'), '1'); assert.equal(u.searchParams.get('extratags'), '1'); assert.equal(u.searchParams.get('limit'), '5');
  assert.ok(X.NOMINATIM_MIN_INTERVAL_MS >= 1000, 'at most one request per second');
});
test('OpenStreetMap result fills the form: Thai and English names, location, valid phones only, https site, hours, id', () => {
  const f = X.fromNominatim({ osm_type: 'way', osm_id: 123, lat: '14.5281234567', lon: '100.9101', name: 'โรงพยาบาลสระบุรี', display_name: 'โรงพยาบาลสระบุรี, ถนนเทศบาล 4, สระบุรี',
    namedetails: { name: 'โรงพยาบาลสระบุรี', 'name:en': 'Saraburi Hospital' }, extratags: { phone: '+66 36 316 555; 036-316-555', 'contact:phone': 'call us', website: 'https://www.sbh.go.th', opening_hours: '24/7' } });
  assert.deepEqual(f, { osmId: 'way/123', nameTh: 'โรงพยาบาลสระบุรี', nameEn: 'Saraburi Hospital', lat: 14.528123, lng: 100.9101, phones: ['+66 36 316 555', '036-316-555'],
    address: 'โรงพยาบาลสระบุรี, ถนนเทศบาล 4, สระบุรี', hours: '24/7', url: 'https://www.sbh.go.th' });
});
test('OpenStreetMap result with little data: English-only name, no phone, http site dropped, bad coordinates dropped', () => {
  const f = X.fromNominatim({ osm_type: 'node', osm_id: 9, lat: 'x', lon: '100', name: 'PTT Station', extratags: { website: 'http://insecure.example' } });
  assert.equal(f.nameEn, 'PTT Station'); assert.equal(f.nameTh, ''); assert.equal(f.lat, null); assert.equal(f.lng, null); assert.deepEqual(f.phones, []); assert.equal(f.url, ''); assert.equal(f.osmId, 'node/9');
  assert.equal(X.fromNominatim({ osm_type: 'bogus', osm_id: 1 }).osmId, null);
  assert.equal(X.fromNominatim({ name: 'x'.repeat(200) }).nameEn.length, 120);
});
const art = (over = {}) => ({ id: 'a', kind: 'news', title_th: 'ข่าว', title_en: null, body_th: 'เนื้อหา', body_en: null, cover_path: null, source_url: null, lat: null, lng: null, pinned: false, published: true, published_at: '2027-01-01T00:00:00Z', expires_at: null, updated_at: '2027-01-01T00:00:00Z', ...over });
const ain = (over = {}) => ({ kind: 'news', titleTh: 'ปิดถนน', titleEn: '', bodyTh: '**ปิด**', bodyEn: '', sourceUrl: '', lat: null, lng: null, pinned: false, expiresAt: '', ...over });
test('articles: Thai title and body required, English optional, source link https, location pair, expiry at the end of the day in Thailand', () => {
  const r = X.validateArticle(ain({ titleEn: ' Road  closed ', sourceUrl: 'https://www.example.go.th/news/1', expiresAt: '2027-04-16', pinned: true }));
  assert.ok(r.ok); assert.equal(r.row.title_en, 'Road closed'); assert.equal(r.row.body_en, null); assert.equal(r.row.expires_at, '2027-04-16T23:59:59+07:00'); assert.equal(r.row.pinned, true);
  assert.equal(X.validateArticle(ain({ kind: 'blog' })).error, 'kind');
  assert.equal(X.validateArticle(ain({ titleTh: ' ' })).error, 'title');
  assert.equal(X.validateArticle(ain({ bodyTh: '' })).error, 'body');
  assert.equal(X.validateArticle(ain({ titleTh: 'x'.repeat(151) })).error, 'length');
  assert.equal(X.validateArticle(ain({ bodyEn: 'x'.repeat(10001) })).error, 'length');
  for (const bad of ['http://a.org', 'javascript:x', 'https://a b']) assert.equal(X.validateArticle(ain({ sourceUrl: bad })).error, 'url', bad);
  assert.equal(X.validateArticle(ain({ kind: 'idea', lat: 13 })).error, 'location');
  assert.ok(X.validateArticle(ain({ kind: 'idea', lat: 13.7, lng: 100.5 })).ok);
  assert.equal(X.validateArticle(ain({ expiresAt: '16/4/2027' })).error, 'expires');
});
test('articles: the list hides drafts and expired ones, filters by kind, puts pinned first, then newest', () => {
  const now = Date.parse('2027-01-10T00:00:00Z');
  const list = [
    art({ id: 'old', published_at: '2027-01-01T00:00:00Z' }), art({ id: 'new', published_at: '2027-01-05T00:00:00Z' }),
    art({ id: 'pin', pinned: true, published_at: '2026-12-01T00:00:00Z' }), art({ id: 'draft', published: false }),
    art({ id: 'gone', expires_at: '2027-01-09T00:00:00Z' }), art({ id: 'idea', kind: 'idea', published_at: '2027-01-06T00:00:00Z' }),
  ];
  assert.deepEqual(X.listArticles(list, { kind: null, now }).map((a) => a.id), ['pin', 'idea', 'new', 'old']);
  assert.deepEqual(X.listArticles(list, { kind: 'idea', now }).map((a) => a.id), ['idea']);
});
test('articles: title and body follow the screen language and fall back to Thai; cover names are new for every upload', () => {
  assert.equal(X.articleTitle(art({ title_en: 'News' }), 'en'), 'News'); assert.equal(X.articleTitle(art(), 'en'), 'ข่าว'); assert.equal(X.articleBody(art({ body_en: 'Body' }), 'th'), 'เนื้อหา');
  assert.match(X.coverPathFor('aaaaaaaa-0000-0000-0000-000000000001', 1798900000000), /^articles\/[0-9a-f-]{36}-[0-9]{10,14}\.(jpg|png|webp)$/, 'matches the database rule');
  assert.notEqual(X.coverPathFor('a', 1), X.coverPathFor('a', 2));
});
test('an old copy on the phone without articles still loads', () => {
  assert.deepEqual(X.parseCache(JSON.stringify({ fetchedAt: 1, categories: [], places: [] })).articles, []);
});
test('provinces: 77, unique, Saraburi and Bangkok included', () => {
  assert.equal(X.THAI_PROVINCES.length, 77); assert.equal(new Set(X.THAI_PROVINCES.map((p) => p.th)).size, 77); assert.equal(new Set(X.THAI_PROVINCES.map((p) => p.en)).size, 77);
  assert.ok(X.THAI_PROVINCES.some((p) => p.th === 'สระบุรี')); assert.ok(X.THAI_PROVINCES.some((p) => p.th === 'กรุงเทพมหานคร'));
});
test('overpass query: province boundary by Thai name (with or without จังหวัด), only the chosen kinds, area printed first, capped results', () => {
  const q = X.buildOverpassQuery('สระบุรี', ['hospital', 'fuel']);
  assert.match(q, /\["name:th"~"\^\(จังหวัด\)\?สระบุรี\$"\]->\.p;/); assert.match(q, /\.p out ids;/);
  assert.match(q, /nwr\["amenity"="hospital"\]\(area\.p\);/); assert.match(q, /nwr\["amenity"="charging_station"\]\(area\.p\);/);
  assert.doesNotMatch(q, /car_repair|police/); assert.match(q, /out center tags 1000;/); assert.match(q, /\[timeout:90\]/);
  assert.match(X.buildOverpassQuery('กรุงเทพมหานคร', ['garage']), /"\^กรุงเทพมหานคร\$"/);
  assert.match(X.buildOverpassQuery('a"b', ['garage']), /a\\"b/, 'quotes in a name cannot break the query');
  assert.ok(!X.OSM_IMPORT_RULES.some((r) => r.key === 'emergency'), 'emergency numbers are never imported');
});
test('overpass answer: area found or not, categories by tags, highway/tourist police only, ways use their centre, address from addr tags', () => {
  const r = X.parseOverpass([
    { type: 'area', id: 3601908818 },
    { type: 'way', id: 1, center: { lat: 14.53, lon: 100.91 }, tags: { amenity: 'hospital', name: 'โรงพยาบาลสระบุรี', 'name:en': 'Saraburi Hospital', phone: '036 316 555', 'addr:street': 'ถนนเทศบาล 4', 'addr:province': 'สระบุรี' } },
    { type: 'node', id: 2, lat: 14.6, lon: 100.9, tags: { amenity: 'police', name: 'สถานีตำรวจภูธรเมือง' } },
    { type: 'node', id: 3, lat: 14.6, lon: 100.9, tags: { amenity: 'police', name: 'ตำรวจทางหลวง กก.2' } },
    { type: 'node', id: 4, lat: 14.7, lon: 101, tags: { amenity: 'fuel', brand: 'PTT' } },
    { type: 'node', id: 5, lat: 14.7, lon: 101, tags: { shop: 'bakery', name: 'x' } },
  ]);
  assert.equal(r.areaFound, true);
  assert.deepEqual(r.rows.map((x) => [x.osmId, x.categoryKey]), [['way/1', 'hospital'], ['node/3', 'police'], ['node/4', 'fuel']]);
  assert.deepEqual([r.rows[0].lat, r.rows[0].lng, r.rows[0].nameTh, r.rows[0].nameEn, r.rows[0].phones, r.rows[0].address], [14.53, 100.91, 'โรงพยาบาลสระบุรี', 'Saraburi Hospital', ['036 316 555'], 'ถนนเทศบาล 4 สระบุรี']);
  assert.equal(r.rows[2].nameEn, 'PTT', 'a fuel station with only a brand is named by the brand');
  assert.equal(X.parseOverpass([{ type: 'node', id: 6, lat: 1, lon: 1, tags: { amenity: 'fuel' } }]).rows[0].nameEn, '', 'no name and no brand: the admin must add a name or skip it');
  assert.equal(X.parseOverpass([]).areaFound, false);
});
console.log(`\n${passed} passed`);
