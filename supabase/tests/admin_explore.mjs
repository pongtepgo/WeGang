// Phase 8 A: admin roles and Explore useful places.
import assert from 'node:assert/strict';
import { A, B, C, run, val, count, fails, affected, test } from './lib.mjs';
// A = first super admin (added by hand, as the README says), B = places admin, C = ordinary user.
val('admin', `insert into public.admin_roles (user_id, role) select id, 'super' from auth.users where lower(email) = lower('A@example.com')`);
const D = 'dddddddd-0000-0000-0000-00000000000d';
val('admin', `insert into auth.users (id, email) values ('${D}', 'dave@example.com')`);
const cat = (key) => val('admin', `select id from public.explore_categories where key = '${key}'`);
test('admins: the first super admin is added by email; everyone sees only their own roles', () => {
  assert.equal(val(A, `select public.my_admin_roles()::text`), '{super}');
  assert.equal(val(C, `select public.my_admin_roles()::text`), '{}');
  assert.equal(count(C, `select * from public.admin_roles`), 0);
  const anon = run('anon', `select public.my_admin_roles()`); assert.ok(!anon.ok);
});
test('admins: a super admin grants roles by email (case does not matter) and lists admins; others cannot', () => {
  val(A, `select public.admin_grant('BOB@example.com', 'places')`);
  val(A, `select public.admin_grant('bob@example.com', 'places')`); // twice is harmless
  assert.equal(val(B, `select public.my_admin_roles()::text`), '{places}');
  fails(A, `select public.admin_grant('nobody@example.com', 'places')`, /no_such_user/);
  fails(A, `select public.admin_grant('bob@example.com', 'king')`, /bad_role/);
  fails(B, `select public.admin_grant('carol@example.com', 'places')`, /not_allowed/);
  fails(B, `select public.admin_grant('bob@example.com', 'super')`, /not_allowed/, 'a places admin cannot make themselves super');
  fails(C, `select * from public.admin_list()`, /not_allowed/);
  const list = val(A, `select email || ':' || roles::text from public.admin_list() order by email`).split('\n');
  assert.deepEqual(list, ['a@example.com:{super}', 'bob@example.com:{places}']);
  fails(B, `insert into public.admin_roles (user_id, role) values ('${B}', 'super')`, /permission denied/);
  fails(B, `update public.admin_roles set role = 'super' where user_id = '${B}'`, /permission denied/);
});
test('admins: every grant and revoke is recorded; only super admins read the record', () => {
  assert.equal(count(A, `select * from public.admin_audit where action = 'grant' and role = 'places' and target_email = 'bob@example.com'`), 1, 'the repeated grant is not recorded twice');
  assert.equal(count(B, `select * from public.admin_audit`), 0);
});
test('admins: a super admin can add another super; the last super admin cannot be removed', () => {
  fails(A, `select public.admin_revoke('${A}', 'super')`, /last_super/);
  val(A, `select public.admin_grant('dave@example.com', 'super')`);
  val(D, `select public.admin_revoke('${A}', 'super')`);
  assert.equal(val(A, `select public.my_admin_roles()::text`), '{}');
  fails(D, `select public.admin_revoke('${D}', 'super')`, /last_super/);
  val(D, `select public.admin_grant('a@example.com', 'super')`); // back to the start for the next tests
  assert.equal(count(D, `select * from public.admin_audit where action = 'revoke'`), 1);
});
test('categories: the 8 starting categories exist in order, and everyone (even signed out) reads them', () => {
  assert.deepEqual(val('anon', `select string_agg(key, ',' order by position) from public.explore_categories`).split(','), ['emergency', 'hospital', 'police', 'garage', 'fuel', 'tyres', 'rest', 'other']);
  assert.equal(count(C, `select * from public.explore_categories`), 8);
});
test('categories: only places admins (and supers) change them; a hidden category disappears for the public', () => {
  assert.equal(affected(C, `update public.explore_categories set name_en = 'x' where key = 'other'`), 0);
  fails(C, `insert into public.explore_categories (name_th, name_en) values ('x', 'x')`, /row-level security/);
  assert.equal(affected(B, `update public.explore_categories set is_active = false where key = 'other'`), 1);
  assert.equal(count('anon', `select * from public.explore_categories`), 7);
  assert.equal(count(B, `select * from public.explore_categories`), 8, 'admins still see it');
  assert.equal(affected(A, `update public.explore_categories set is_active = true where key = 'other'`), 1);
  fails(B, `update public.explore_categories set color = 'red' where key = 'other'`, /color_check/);
});
let placeId;
test('places: a places admin adds a draft; nobody else sees it until it is published; then everyone does', () => {
  placeId = val(B, `insert into public.explore_places (category_id, name_th, name_en, lat, lng, phones, verified_at, created_by) values ('${cat('hospital')}', 'โรงพยาบาลทดสอบ', 'Test Hospital', 14.5, 100.9, '{036-123 456,+66 36 123 456}', '2027-01-02', '${B}') returning id`).split('\n')[0];
  assert.equal(count('anon', `select * from public.explore_places`), 0);
  assert.equal(count(C, `select * from public.explore_places`), 0);
  assert.equal(affected(B, `update public.explore_places set published = true where id = '${placeId}'`), 1);
  assert.equal(count('anon', `select * from public.explore_places`), 1);
  assert.equal(count(C, `select * from public.explore_places where id = '${placeId}'`), 1);
});
test('places: ordinary people, and news-only admins, cannot add, change or delete places', () => {
  val(A, `select public.admin_grant('carol@example.com', 'news')`);
  for (const who of [C, 'anon']) {
    const r = run(who, `insert into public.explore_places (category_id, name_en) values ('${cat('other')}', 'spam')`); assert.ok(!r.ok);
  }
  assert.equal(affected(C, `update public.explore_places set name_en = 'hacked' where id = '${placeId}'`), 0);
  assert.equal(affected(C, `delete from public.explore_places where id = '${placeId}'`), 0);
  const anonDel = run('anon', `delete from public.explore_places where id = '${placeId}'`); assert.ok(!anonDel.ok || anonDel.out === '');
  assert.equal(val('admin', `select name_en from public.explore_places where id = '${placeId}'`), 'Test Hospital');
  val(A, `select public.admin_revoke('${C}', 'news')`);
});
test('places: a super admin can do what a places admin can', () => {
  assert.equal(affected(A, `update public.explore_places set note = 'open 24 h' where id = '${placeId}'`), 1);
});
test('places: hiding the category hides its places for the public', () => {
  val(B, `update public.explore_categories set is_active = false where key = 'hospital'`);
  assert.equal(count('anon', `select * from public.explore_places`), 0);
  val(B, `update public.explore_categories set is_active = true where key = 'hospital'`);
  assert.equal(count('anon', `select * from public.explore_places`), 1);
});
test('places: a name, a whole location (or none), valid phone numbers and an https link are required', () => {
  const ins = (cols, vals) => `insert into public.explore_places (category_id, ${cols}) values ('${cat('emergency')}', ${vals})`;
  assert.ok(run(B, ins('name_th, phones', `'เบอร์ทดสอบ', '{1669}'`)).ok, 'a national number without location is fine');
  fails(B, ins('phones', `'{1669}'`), /explore_places_has_name/);
  fails(B, ins('name_en, lat', `'x', 13`), /explore_places_location_pair/);
  for (const bad of ["'{12}'", "'{abc}'", "'{1669x}'", "'{1,2,3,4,5,6}'", "'{--12}'"]) fails(B, ins('name_en, phones', `'x', ${bad}`), /explore_places_phones/);
  fails(B, ins('name_en, url', `'x', 'http://insecure.example'`), /url_check/);
  fails(B, ins('name_en, url', `'x', 'javascript:alert(1)'`), /url_check/);
  assert.ok(run(B, ins('name_en, url', `'x', 'https://example.org/page'`)).ok);
  fails(B, ins('name_en, note', `'x', '${'n'.repeat(501)}'`), /note_check/);
});
test('places: a category with places cannot be deleted by mistake', () => {
  fails(B, `delete from public.explore_categories where key = 'hospital'`, /foreign key/);
});
