import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

const A = 'aaaaaaaa-0000-0000-0000-00000000000a', B = 'bbbbbbbb-0000-0000-0000-00000000000b', C = 'cccccccc-0000-0000-0000-00000000000c';
const T1 = '11111111-1111-1111-1111-111111111111', T2 = '33333333-3333-3333-3333-333333333333';
const dashedSql = (s) => s.replace(/'/g, "''");

// Runs SQL as a given identity: role 'authenticated' with a user id, 'anon', or 'admin' (postgres, bypasses RLS).
function run(who, sql) {
  const prefix = who === 'admin' ? '' : who === 'anon' ? "set role anon; set request.jwt.claim.sub = ''; " : `set role authenticated; set request.jwt.claim.sub = '${who}'; `;
  try {
    const out = execFileSync('docker', ['exec', '-i', process.env.PG_CONTAINER ?? 'wegang-pgtest', 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At', '-F', '|', '-c', prefix + sql], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    // psql prints command tags (e.g. "SET") for non-select statements; keep only the last statement's rows.
    const lines = out.split('\n').filter((l) => l && !/^(SET|INSERT \d+ \d+|UPDATE \d+|DELETE \d+|RESET)$/.test(l));
    return { ok: true, out: lines.join('\n') };
  } catch (e) {
    return { ok: false, err: String(e.stderr || e.message).replace(/\n/g, ' ').trim() };
  }
}
const val = (who, sql) => { const r = run(who, sql); assert.ok(r.ok, `query failed: ${r.err}\n${sql}`); return r.out; };
const count = (who, sql) => Number(val(who, `select count(*) from (${sql}) q`));
const fails = (who, sql, pattern) => { const r = run(who, sql); assert.ok(!r.ok, `expected failure but succeeded: ${sql}`); if (pattern) assert.match(r.err, pattern, `wrong error for: ${sql}\n${r.err}`); };
const affected = (who, dml) => Number(val(who, `with x as (${dml} returning 1) select count(*) from x`));

let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };

// ── setup (admin) ──
run('admin', `insert into auth.users (id, email, raw_user_meta_data) values ('${C}', 'carol@example.com', '{"name":"Carol","picture":"https://x/c.png"}')`);
run('admin', `delete from public.pois where title = 'Legacy poi'`);

test('trigger creates a profile for new users (name / picture fallbacks)', () => {
  assert.equal(val('admin', `select display_name || '|' || avatar_url from public.profiles where id = '${C}'`), 'Carol|https://x/c.png');
});

test('owner creates a trip: owner membership added automatically', () => {
  val(A, `insert into public.trips (id, name, created_at) values ('${T2}', 'Alice trip', now())`);
  assert.equal(val('admin', `select role from public.trip_members where trip_id = '${T2}' and user_id = '${A}'`), 'owner');
  val(A, `insert into public.pois (id, trip_id, title, lat, lng, created_at) values ('44444444-4444-4444-4444-444444444444','${T2}','Alice cafe',1,1,now())`);
  val(A, `insert into public.media (id, trip_id, kind, taken_at) values ('55555555-5555-5555-5555-555555555555','${T2}','photo',now())`);
  val(A, `insert into public.track_points (trip_id, session, ts, lat, lng) values ('${T2}',1,'2026-12-29T10:00:00Z',1,1)`);
});

test('users cannot create trips owned by someone else', () => {
  fails(B, `insert into public.trips (id, user_id, name, created_at) values ('66666666-6666-6666-6666-666666666666','${A}','spoof',now())`, /row-level security/);
});

test('non-members (and anon) see and change nothing in the trip', () => {
  for (const who of [B, C, 'anon']) {
    for (const t of ['trips', 'pois', 'media', 'track_points', 'trip_members']) {
      const r = run(who, `select count(*) from public.${t} where ${t === 'trips' ? 'id' : 'trip_id'} = '${T2}'`);
      assert.ok(!r.ok || r.out === '0', `${who} saw ${t}: ${r.out}`);
    }
  }
  fails(B, `insert into public.pois (id, trip_id, title, lat, lng, created_at) values ('77777777-7777-7777-7777-777777777777','${T2}','x',1,1,now())`, /row-level security/);
  fails(C, `insert into public.track_points (trip_id, session, ts, lat, lng) values ('${T2}',1,now(),1,1)`, /row-level security/);
});

test('only owners can create invites; anon cannot call the functions at all', () => {
  fails(B, `select public.create_trip_invite('${T2}')`, /forbidden/);
  fails(C, `select public.create_trip_invite('${T2}')`, /forbidden/);
  fails('anon', `select public.create_trip_invite('${T2}')`, /permission denied/);
  fails('anon', `select public.join_trip('ABCDEFGHJK')`, /permission denied/);
  fails(A, `select public.create_trip_invite('${T2}', 0, 5)`, /invalid_arguments/);
  fails(A, `select public.create_trip_invite('${T2}', 7, 51)`, /invalid_arguments/);
});

let code;
test('owner creates an invite code (10 chars, unambiguous alphabet); only the owner can list invites', () => {
  code = val(A, `select public.create_trip_invite('${T2}', 7, 2)`);
  assert.match(code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/);
  assert.equal(count(A, `select * from public.trip_invites`), 1);
  assert.equal(count(B, `select * from public.trip_invites`), 0);
  assert.equal(count(C, `select * from public.trip_invites`), 0);
  const r = run('anon', `select * from public.trip_invites`); assert.ok(!r.ok || r.out === '');
});

test('wrong, malformed and empty codes all give the same generic error', () => {
  for (const c of ['AAAAAAAAAA', '', 'x', "'; drop table trips; --"]) fails(C, `select public.join_trip('${dashedSql(c)}')`, /invalid_invite/);
  assert.equal(count('admin', `select * from public.trips`), 2); // nothing dropped
  fails('anon', `select public.join_trip('${code}')`, /permission denied/);
});

test('member joins (case/dash insensitive) and gets read access to everything in the trip', () => {
  const messy = (code.slice(0, 5) + '-' + code.slice(5)).toLowerCase();
  assert.equal(val(B, `select public.join_trip('${messy}')`), T2);
  assert.equal(count(B, `select * from public.trips where id = '${T2}'`), 1);
  assert.equal(count(B, `select * from public.pois where trip_id = '${T2}'`), 1);
  assert.equal(count(B, `select * from public.media where trip_id = '${T2}'`), 1);
  assert.equal(count(B, `select * from public.track_points where trip_id = '${T2}'`), 1);
  assert.equal(count(B, `select * from public.trip_members where trip_id = '${T2}'`), 2);
  assert.equal(count(B, `select * from public.profiles where id = '${A}'`), 1);
  assert.equal(count(A, `select * from public.profiles where id = '${B}'`), 1);
});

test('joining twice does not use up another invite slot', () => {
  assert.equal(val(B, `select public.join_trip('${code}')`), T2);
  assert.equal(val('admin', `select uses from public.trip_invites where code = '${code}'`), '1');
});

test('max uses: the last slot works, then the code is dead', () => {
  assert.equal(val(C, `select public.join_trip('${code}')`), T2);
  run('admin', `delete from public.trip_members where user_id = '${C}'`);
  fails(C, `select public.join_trip('${code}')`, /invalid_invite/); // 2 of 2 used
});

test('expired and revoked codes are rejected; only the owner can revoke', () => {
  const c2 = val(A, `select public.create_trip_invite('${T2}', 1, 5)`);
  run('admin', `update public.trip_invites set expires_at = now() - interval '1 second' where code = '${c2}'`);
  fails(C, `select public.join_trip('${c2}')`, /invalid_invite/);
  const c3 = val(A, `select public.create_trip_invite('${T2}', 7, 5)`);
  const id3 = val(A, `select id from public.trip_invites where code = '${c3}'`);
  fails(B, `select public.revoke_trip_invite('${id3}')`, /forbidden/);
  fails(C, `select public.revoke_trip_invite('${id3}')`, /forbidden/);
  val(A, `select public.revoke_trip_invite('${id3}')`);
  fails(C, `select public.join_trip('${c3}')`, /invalid_invite/);
});

test('member can add own content but not spoof the author or write into other trips', () => {
  val(B, `insert into public.pois (id, trip_id, title, lat, lng, created_at) values ('88888888-8888-8888-8888-888888888888','${T2}','Bob view',2,2,now())`);
  fails(B, `insert into public.pois (id, trip_id, user_id, title, lat, lng, created_at) values ('99999999-9999-9999-9999-999999999999','${T2}','${A}','fake',2,2,now())`, /row-level security/);
  fails(B, `insert into public.pois (id, trip_id, title, lat, lng, created_at) values ('99999999-9999-9999-9999-999999999998','${T1}','other trip',2,2,now())`, /row-level security/);
  val(B, `insert into public.media (id, trip_id, kind, taken_at) values ('aaaaaaaa-1111-1111-1111-111111111111','${T2}','video',now())`);
});

test('member cannot edit or delete other members content, or the trip itself', () => {
  assert.equal(affected(B, `update public.pois set title = 'hacked' where id = '44444444-4444-4444-4444-444444444444'`), 0);
  assert.equal(affected(B, `delete from public.pois where id = '44444444-4444-4444-4444-444444444444'`), 0);
  assert.equal(affected(B, `update public.media set caption = 'x' where id = '55555555-5555-5555-5555-555555555555'`), 0);
  assert.equal(affected(B, `delete from public.media where id = '55555555-5555-5555-5555-555555555555'`), 0);
  assert.equal(affected(B, `update public.trips set name = 'hacked' where id = '${T2}'`), 0);
  assert.equal(affected(B, `delete from public.trips where id = '${T2}'`), 0);
  assert.equal(val('admin', `select title from public.pois where id = '44444444-4444-4444-4444-444444444444'`), 'Alice cafe');
  assert.equal(affected(B, `update public.pois set title = 'Bob view 2' where id = '88888888-8888-8888-8888-888888888888'`), 1);
  fails(B, `insert into public.pois (id, trip_id, title, lat, lng, created_at) values ('44444444-4444-4444-4444-444444444444','${T2}','takeover',1,1,now()) on conflict (id) do update set title = excluded.title`, /row-level security/);
});

test('both members can record the same session number at the same instant', () => {
  val(B, `insert into public.track_points (trip_id, session, ts, lat, lng) values ('${T2}',1,'2026-12-29T10:00:00Z',5,5)`);
  assert.equal(count(A, `select * from public.track_points where trip_id = '${T2}'`), 2);
  assert.equal(affected(B, `delete from public.track_points where trip_id = '${T2}' and user_id = '${A}'`), 0);
  fails(B, `insert into public.track_points (trip_id, user_id, session, ts, lat, lng) values ('${T2}','${A}',1,now(),9,9)`, /row-level security/);
});

test('updated_at is set by the server, whatever the client sends', () => {
  val(B, `update public.pois set updated_at = '2000-01-01' where id = '88888888-8888-8888-8888-888888888888'`);
  assert.equal(val('admin', `select updated_at > now() - interval '1 minute' from public.pois where id = '88888888-8888-8888-8888-888888888888'`), 't');
});

test('profiles: visible to co-members only; only display_name is editable and only by its owner', () => {
  assert.equal(count(C, `select * from public.profiles where id in ('${A}','${B}')`), 0);
  assert.equal(count(C, `select * from public.profiles where id = '${C}'`), 1);
  assert.equal(affected(B, `update public.profiles set display_name = 'Bobby' where id = '${B}'`), 1);
  assert.equal(affected(B, `update public.profiles set display_name = 'pwned' where id = '${A}'`), 0);
  fails(B, `update public.profiles set avatar_url = 'http://evil' where id = '${B}'`, /permission denied/);
  fails(B, `insert into public.profiles (id, display_name) values ('${C}', 'x')`, /permission denied/);
});

test('direct writes to membership and invite tables are not possible', () => {
  fails(B, `insert into public.trip_members (trip_id, user_id) values ('${T1}', '${B}')`, /permission denied/);
  fails(B, `update public.trip_members set role = 'owner' where user_id = '${B}'`, /permission denied/);
  fails(B, `delete from public.trip_members where user_id = '${A}'`, /permission denied/);
  fails(A, `insert into public.trip_invites (trip_id, code, expires_at, max_uses) values ('${T2}','MYOWNCODE1', now() + interval '1 day', 5)`, /permission denied/);
});

test('storage: members read shared files; uploads only into own folder of a trip you belong to', () => {
  const put = (who, name) => run(who, `insert into storage.objects (bucket_id, name, owner_id) values ('media', '${name}', '${who}')`);
  assert.ok(put(A, `${A}/${T2}/x.jpg`).ok); assert.ok(put(B, `${B}/${T2}/y.jpg`).ok);
  assert.ok(!put(B, `${A}/${T2}/z.jpg`).ok, 'B wrote into A folder');
  assert.ok(!put(C, `${C}/${T2}/w.jpg`).ok, 'C (non-member) uploaded into trip');
  assert.ok(!put(B, `${B}/${T1}/q.jpg`).ok, 'B uploaded for trip they are not in');
  for (const weird of [`${B}/not-a-uuid/q.jpg`, `${B}/q.jpg`, `${B}//q.jpg`, `${B}/'; select 1; --/q.jpg`]) assert.ok(!put(B, weird).ok, `weird path accepted: ${weird}`);
  assert.equal(count(B, `select * from storage.objects where bucket_id='media'`), 2);
  assert.equal(count(A, `select * from storage.objects where bucket_id='media'`), 2);
  assert.equal(count(C, `select * from storage.objects where bucket_id='media'`), 0);
  const anon = run('anon', `select count(*) from storage.objects`); assert.ok(!anon.ok || anon.out === '0');
  assert.equal(affected(B, `delete from storage.objects where name = '${A}/${T2}/x.jpg'`), 0);
  assert.equal(affected(B, `delete from storage.objects where name = '${B}/${T2}/y.jpg'`), 1);
});

test('leaving: owner cannot leave; member can; their content stays and stays attributed', () => {
  fails(A, `select public.leave_trip('${T2}')`, /owner_cannot_leave/);
  val(B, `select public.leave_trip('${T2}')`);
  assert.equal(count(B, `select * from public.trips where id = '${T2}'`), 0);
  assert.equal(count(B, `select * from public.pois where trip_id = '${T2}'`), 0);
  assert.equal(count(A, `select * from public.pois where id = '88888888-8888-8888-8888-888888888888'`), 1);
  assert.equal(count(A, `select * from public.profiles where id = '${B}'`), 1, 'ex-member profile should stay visible to the trip');
  assert.equal(count(C, `select * from public.profiles where id = '${B}'`), 0);
  assert.equal(count(B, `select * from public.profiles where id = '${A}'`), 0, 'ex-member should lose sight of others');
  fails(B, `insert into public.pois (id, trip_id, title, lat, lng, created_at) values ('99999999-9999-9999-9999-999999999997','${T2}','after leaving',1,1,now())`, /row-level security/);
});

test('owner can remove members; members cannot; owner cannot remove self', () => {
  const c = val(A, `select public.create_trip_invite('${T2}', 7, 5)`);
  val(B, `select public.join_trip('${c}')`); val(C, `select public.join_trip('${c}')`);
  fails(B, `select public.remove_trip_member('${T2}', '${C}')`, /forbidden/);
  fails(A, `select public.remove_trip_member('${T2}', '${A}')`, /owner_cannot_leave/);
  val(A, `select public.remove_trip_member('${T2}', '${C}')`);
  assert.equal(count(C, `select * from public.trips where id = '${T2}'`), 0);
  assert.equal(count(B, `select * from public.trips where id = '${T2}'`), 1);
});

test('a trip holds at most 20 members', () => {
  for (let i = 0; i < 19; i++) {
    const id = `dddddddd-0000-0000-0000-${String(i).padStart(12, '0')}`;
    run('admin', `insert into auth.users (id, email) values ('${id}', 'u${i}@x.com'); insert into public.trip_members (trip_id, user_id) values ('${T2}', '${id}')`);
  } // A + B + 19 = 21 already, so trim to exactly 20 first
  run('admin', `delete from public.trip_members where trip_id = '${T2}' and user_id = 'dddddddd-0000-0000-0000-000000000000'`);
  assert.equal(count('admin', `select * from public.trip_members where trip_id = '${T2}'`), 20);
  const c = val(A, `select public.create_trip_invite('${T2}', 7, 5)`);
  fails(C, `select public.join_trip('${c}')`, /invalid_invite/);
  run('admin', `delete from public.trip_members where trip_id = '${T2}' and user_id like 'dddddddd%'`);
});

test('legacy trip from before the migration keeps working for its owner', () => {
  assert.equal(count(A, `select * from public.trips where id = '${T1}'`), 1);
  assert.equal(count(A, `select * from public.track_points where trip_id = '${T1}'`), 1);
  assert.equal(count(B, `select * from public.trips where id = '${T1}'`), 0);
});

test('incremental pull query: rows created after a watermark', () => {
  const before = val('admin', `select now()`);
  val(B, `insert into public.track_points (trip_id, session, ts, lat, lng) values ('${T2}',2,now(),7,7)`);
  assert.equal(count(A, `select * from public.track_points where trip_id = '${T2}' and user_id <> '${A}' and created_at > '${before}'`), 1);
});

test('only the owner can delete the trip; everything cascades', () => {
  assert.equal(affected(B, `delete from public.trips where id = '${T2}'`), 0);
  assert.equal(affected(A, `delete from public.trips where id = '${T2}'`), 1);
  for (const t of ['trip_members', 'trip_invites', 'pois', 'media', 'track_points']) assert.equal(count('admin', `select * from public.${t} where trip_id = '${T2}'`), 0, t);
});

test('app-style upsert (INSERT .. ON CONFLICT DO UPDATE) of a brand-new trip works, and cannot take over someone elses', () => {
  const T9 = '99999999-9999-9999-9999-999999999999';
  const up = (who) => `insert into public.trips (id, name, created_at) values ('${T9}', 'Upserted', now()) on conflict (id) do update set name = excluded.name`;
  val(C, up(C));
  assert.equal(val('admin', `select role from public.trip_members where trip_id = '${T9}' and user_id = '${C}'`), 'owner');
  val(C, up(C)); // second time: plain update path
  fails(B, up(B), /row-level security/);
  val('admin', `delete from public.trips where id = '${T9}'`);
});
console.log(`\n${passed} passed`);
