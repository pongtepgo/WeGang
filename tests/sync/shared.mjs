import './hooks.mjs';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { files, File } from './stubs.mjs';
import { Cloud } from './cloud.mjs';

const R = (p) => import(new URL('../../src/' + p, import.meta.url).href);
const { MIGRATION_V1_SQL, MIGRATION_V2_SQL, MIGRATION_V3_SQL, MIGRATION_V4_SQL, MIGRATION_V5_SQL, MIGRATION_V6_SQL, MIGRATION_V7_SQL, MIGRATION_V8_SQL } = await R('db/schema.ts');
const repo = await R('db/repo.ts'); const engine = await R('sync/engine.ts'); const pull = await R('sync/pull.ts'); const restore = await R('sync/restore.ts'); const groups = await R('sync/groups.ts');

class FakeDb {
  constructor(upto = 8) { this.db = new DatabaseSync(':memory:'); this.db.exec('PRAGMA foreign_keys = ON'); this.db.exec(MIGRATION_V1_SQL); if (upto >= 2) this.db.exec(MIGRATION_V2_SQL); if (upto >= 3) this.db.exec(MIGRATION_V3_SQL); if (upto >= 4) this.db.exec(MIGRATION_V4_SQL); if (upto >= 5) this.db.exec(MIGRATION_V5_SQL); if (upto >= 6) this.db.exec(MIGRATION_V6_SQL); if (upto >= 7) this.db.exec(MIGRATION_V7_SQL); if (upto >= 8) this.db.exec(MIGRATION_V8_SQL); }
  args(p) { return p.length === 1 && Array.isArray(p[0]) ? p[0] : p; }
  async execAsync(sql) { this.db.exec(sql); }
  async runAsync(sql, ...p) { const r = this.db.prepare(sql).run(...this.args(p)); return { lastInsertRowId: Number(r.lastInsertRowid), changes: r.changes }; }
  async getAllAsync(sql, ...p) { return this.db.prepare(sql).all(...this.args(p)).map((r) => ({ ...r })); }
  async getFirstAsync(sql, ...p) { const r = this.db.prepare(sql).get(...this.args(p)); return r ? { ...r } : null; }
  async prepareAsync(sql) { const st = this.db.prepare(sql); return { executeAsync: async (...p) => { st.run(...this.args(p)); }, finalizeAsync: async () => {} }; }
  async withTransactionAsync(fn) { this.db.exec('BEGIN'); try { await fn(); this.db.exec('COMMIT'); } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
}

const A = 'aaaaaaaa-0000-0000-0000-00000000000a', B = 'bbbbbbbb-0000-0000-0000-00000000000b', C = 'cccccccc-0000-0000-0000-00000000000c';
const hex = (id) => id.replace(/-/g, '');
const norm = hex;
let passed = 0;
const test = async (name, fn) => { try { File.failDownloads = null; await fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.stack.split('\n').slice(0, 4).join('\n     ')); process.exitCode = 1; } };
const newCloud = () => { const c = new Cloud(); c.addUser(A, 'Alice'); c.addUser(B, 'Bob'); c.addUser(C, 'Carol'); return c; };
const sync = async (db, cloud, user) => { const client = cloud.client(user); const p = await pull.pullSharedTrips(db, client, user); const s = await engine.runSync(db, client, user); return { s, p }; };
const addPoints = async (db, tripId, session, n, start = 1000) => { for (let i = 0; i < n; i++) await db.runAsync('INSERT INTO track_points (trip_id, session, lat, lng, ts) VALUES (?,?,?,?,?)', tripId, session, 13 + i / 1e4, 100, start + i * 1000); };
const addMedia = async (db, tripId, name, kind = 'photo') => { const path = `media/${tripId}/${name}`; files.set('DOC/' + path, { size: 1000 }); return repo.createMedia(db, { tripId, kind, path, lat: 13.7, lng: 100.5, takenAt: 1700000000000, durationMs: null }); };

// Alice has a backed-up trip and invites Bob, who joins and syncs on his own device.
async function aliceAndBob() {
  const cloud = newCloud(); const da = new FakeDb(); const db = new FakeDb();
  const t = await repo.createTrip(da, 'Chiang Mai', 'north'); const poiId = await repo.createPoi(da, { tripId: t, title: 'Cafe', note: 'good', lat: 18.8, lng: 98.9 });
  await addPoints(da, t, 1, 30); await addMedia(da, t, 'a.jpg');
  await sync(da, cloud, A);
  const tripUuid = (await da.getFirstAsync('SELECT uuid FROM trips')).uuid;
  const code = await groups.createInvite(cloud.client(A), tripUuid);
  const joined = await groups.joinTrip(cloud.client(B), code);
  assert.equal(hex(joined), tripUuid);
  return { cloud, da, db, t, poiId, tripUuid, code };
}

await test('local migration v2 -> v3 keeps data and pending deletes', async () => {
  const d = new FakeDb(2); d.db.exec("INSERT INTO trips (uuid, name, note, created_at, updated_at) VALUES (lower(hex(randomblob(16))), 'Old', '', 1, 1)"); d.db.exec("INSERT INTO pending_deletes (kind, uuid, remote_path) VALUES ('media','abc','p/x.jpg'), ('trip','def',NULL)");
  d.db.exec(MIGRATION_V3_SQL);
  assert.equal((await d.getFirstAsync('SELECT owner_id, access_lost, pulled_at FROM trips')).owner_id, null);
  const pd = await d.getAllAsync('SELECT kind, uuid, remote_path FROM pending_deletes ORDER BY id'); assert.deepEqual(pd.map((r) => r.kind), ['media', 'trip']);
  d.db.exec("INSERT INTO pending_deletes (kind, uuid) VALUES ('leave','zzz')"); // the new kind is allowed
  assert.equal((await d.getFirstAsync('SELECT COUNT(*) AS n FROM trip_members_local')).n, 0);
  d.db.exec(MIGRATION_V4_SQL); // v3 -> v4 keeps the pending deletes too and allows the new kind
  assert.deepEqual((await d.getAllAsync('SELECT kind FROM pending_deletes ORDER BY id')).map((r) => r.kind), ['media', 'trip', 'leave']);
  d.db.exec("INSERT INTO pending_deletes (kind, uuid) VALUES ('plan','p1')");
  assert.equal((await d.getFirstAsync('SELECT COUNT(*) AS n FROM plan_stops')).n, 0);
});

await test('joining: the invited member downloads the trip with owner, members and Alice\'s content as read-only', async () => {
  const { cloud, db } = await aliceAndBob();
  const { p } = await sync(db, cloud, B);
  assert.deepEqual(p.errors, []); assert.equal(p.newTrips, 1);
  const trip = await db.getFirstAsync('SELECT * FROM trips'); assert.equal(trip.owner_id, hex(A)); assert.equal(trip.on_server, 1); assert.equal(trip.dirty, 0);
  const poi = await db.getFirstAsync('SELECT * FROM pois'); assert.equal(poi.author_id, hex(A)); assert.equal(poi.dirty, 0);
  assert.equal((await db.getFirstAsync('SELECT COUNT(*) AS n FROM track_points WHERE author_id = ?', hex(A))).n, 30);
  const media = await db.getFirstAsync('SELECT * FROM media'); assert.equal(media.author_id, hex(A)); assert.ok(files.has('DOC/' + media.path), 'Alice photo downloaded');
  const members = await repo.listMembers(db, trip.id); assert.deepEqual(members.map((m) => [m.display_name, m.role]), [['Alice', 'owner'], ['Bob', 'member']]);
});

await test('nothing of Alice\'s is ever uploaded back by Bob', async () => {
  const { cloud, db } = await aliceAndBob(); await sync(db, cloud, B); cloud.log.length = 0;
  const r = await sync(db, cloud, B); assert.deepEqual(r.s.errors, []);
  assert.equal(cloud.log.filter((l) => l[0] === 'upsert' || l[0] === 'delete').length, 0, JSON.stringify(cloud.log.filter((l) => l[0] === 'upsert')));
  assert.deepEqual(cloud.rejected, []); assert.deepEqual({ ...(await engine.getPendingCounts(db)) }, { records: 0, points: 0, files: 0, deletes: 0 });
});

await test('both record and add things; each sees the other\'s content, authored correctly, no duplicates', async () => {
  const { cloud, da, db, t } = await aliceAndBob(); await sync(db, cloud, B);
  const bt = (await db.getFirstAsync('SELECT id FROM trips')).id;
  const bPoi = await repo.createPoi(db, { tripId: bt, title: 'Bob view', note: '', lat: 18.9, lng: 99 }); await addPoints(db, bt, 1, 12, 5000); await addMedia(db, bt, 'b.jpg'); await sync(db, cloud, B);
  const { p } = await sync(da, cloud, A); assert.deepEqual(p.errors, []);
  assert.equal(p.pois, 1); assert.equal(p.media, 1);
  const pois = await da.getAllAsync('SELECT title, author_id FROM pois ORDER BY title'); assert.deepEqual(pois.map((x) => [x.title, x.author_id]), [['Bob view', hex(B)], ['Cafe', null]]);
  assert.equal((await da.getFirstAsync('SELECT COUNT(*) AS n FROM track_points WHERE author_id = ?', hex(B))).n, 12);
  assert.equal((await da.getFirstAsync('SELECT COUNT(*) AS n FROM track_points WHERE author_id IS NULL')).n, 30);
  assert.equal((await da.getFirstAsync('SELECT COUNT(*) AS n FROM media WHERE author_id = ?', hex(B))).n, 1);
  // pulling again changes nothing
  const again = await sync(da, cloud, A); assert.equal((await da.getFirstAsync('SELECT COUNT(*) AS n FROM track_points')).n, 42);
  assert.equal((await da.getFirstAsync('SELECT COUNT(*) AS n FROM pois')).n, 2); assert.deepEqual(cloud.rejected, []);
});

await test('same session number recorded at the same instant by two people both survive', async () => {
  const { cloud, da, db } = await aliceAndBob(); await sync(db, cloud, B); const bt = (await db.getFirstAsync('SELECT id FROM trips')).id;
  await addPoints(da, 1, 2, 3, 7000); await addPoints(db, bt, 2, 3, 7000); await sync(da, cloud, A); await sync(db, cloud, B); await sync(da, cloud, A); await sync(db, cloud, B);
  for (const d of [da, db]) assert.equal((await d.getFirstAsync('SELECT COUNT(*) AS n FROM track_points WHERE session = 2')).n, 6);
});

await test('incremental pull: second pull asks only for points after the watermark', async () => {
  const { cloud, da, db } = await aliceAndBob(); await sync(db, cloud, B); const bt = (await db.getFirstAsync('SELECT id FROM trips')).id;
  await addPoints(db, bt, 1, 200, 9000); await sync(db, cloud, B); await sync(da, cloud, A);
  assert.equal((await da.getFirstAsync('SELECT pulled_at FROM trips')).pulled_at !== null, true);
  await addPoints(db, bt, 1, 5, 900000); await sync(db, cloud, B); cloud.log.length = 0;
  await sync(da, cloud, A); assert.ok(cloud.log.some((l) => l[0] === 'gte' && l[1] === 'track_points'), 'watermark filter used');
  assert.equal((await da.getFirstAsync('SELECT COUNT(*) AS n FROM track_points WHERE author_id = ?', hex(B))).n, 205);
});

await test('many points from a friend are pulled in pages', async () => {
  const { cloud, da, db } = await aliceAndBob(); await sync(db, cloud, B); const bt = (await db.getFirstAsync('SELECT id FROM trips')).id;
  await addPoints(db, bt, 1, 2500, 20000); await sync(db, cloud, B); await sync(da, cloud, A);
  assert.equal((await da.getFirstAsync('SELECT COUNT(*) AS n FROM track_points WHERE author_id = ?', hex(B))).n, 2500);
});

await test('edits and deletions by a friend are followed; my own rows are never overwritten', async () => {
  const { cloud, da, db } = await aliceAndBob(); await sync(db, cloud, B); const bt = (await db.getFirstAsync('SELECT id FROM trips')).id;
  const bp = await repo.createPoi(db, { tripId: bt, title: 'Bob v1', note: '', lat: 1, lng: 1 }); const bm = await addMedia(db, bt, 'b.jpg'); await sync(db, cloud, B); await sync(da, cloud, A);
  await repo.updatePoi(db, bp, { title: 'Bob v2', note: 'n', lat: 2, lng: 2 }); await repo.updateMediaCaption(db, bm, 'sunset'); await sync(db, cloud, B); await sync(da, cloud, A);
  assert.equal((await da.getFirstAsync("SELECT title FROM pois WHERE author_id = ?", hex(B))).title, 'Bob v2'); assert.equal((await da.getFirstAsync('SELECT caption FROM media WHERE author_id = ?', hex(B))).caption, 'sunset');
  await da.runAsync("UPDATE pois SET title = 'Cafe (Alice edit, not synced yet)', dirty = 1 WHERE author_id IS NULL"); await pull.pullSharedTrips(da, cloud.client(A), A);
  assert.equal((await da.getFirstAsync('SELECT title FROM pois WHERE author_id IS NULL')).title, 'Cafe (Alice edit, not synced yet)');
  const bFile = (await da.getFirstAsync('SELECT path FROM media WHERE author_id = ?', hex(B))).path; assert.ok(files.has('DOC/' + bFile));
  await repo.deletePoi(db, bp); await repo.deleteMedia(db, bm); await sync(db, cloud, B); const r = await sync(da, cloud, A);
  assert.equal(r.p.removed, 2); assert.equal((await da.getFirstAsync('SELECT COUNT(*) AS n FROM pois WHERE author_id IS NOT NULL')).n, 0); assert.ok(!files.has('DOC/' + bFile), 'friend file removed locally');
});

await test('Bob deleting the shared trip on his phone means leaving it: it does not come back, Alice keeps everything', async () => {
  const { cloud, da, db } = await aliceAndBob(); await sync(db, cloud, B); const bt = (await db.getFirstAsync('SELECT id FROM trips')).id;
  const bp = await repo.createPoi(db, { tripId: bt, title: 'Bob view', note: '', lat: 1, lng: 1 }); await sync(db, cloud, B); await sync(da, cloud, A);
  await repo.deleteTrip(db, bt); assert.deepEqual((await db.getAllAsync('SELECT kind FROM pending_deletes')).map((r) => r.kind), ['leave']);
  const r = await sync(db, cloud, B); assert.deepEqual(r.s.errors, []); assert.equal((await db.getFirstAsync('SELECT COUNT(*) AS n FROM trips')).n, 0); assert.equal((await db.getFirstAsync('SELECT COUNT(*) AS n FROM pending_deletes')).n, 0);
  assert.equal(cloud.isMember(B, (await da.getFirstAsync('SELECT uuid FROM trips')).uuid), false);
  await sync(db, cloud, B); assert.equal((await db.getFirstAsync('SELECT COUNT(*) AS n FROM trips')).n, 0, 'must not be re-downloaded');
  await sync(da, cloud, A); const members = await repo.listMembers(da, 1); assert.deepEqual(members.map((m) => [m.display_name, m.role]), [['Alice', 'owner'], ['Bob', 'former']]);
  assert.equal((await da.getFirstAsync('SELECT COUNT(*) AS n FROM pois WHERE author_id = ?', hex(B))).n, 1, 'Bob content stays');
});

await test('while the leave is still pending (offline), the trip is not downloaded again', async () => {
  const { cloud, da, db } = await aliceAndBob(); await sync(db, cloud, B); const bt = (await db.getFirstAsync('SELECT id FROM trips')).id;
  await repo.deleteTrip(db, bt); const p = await pull.pullSharedTrips(db, cloud.client(B), B); assert.equal(p.newTrips, 0); assert.equal((await db.getFirstAsync('SELECT COUNT(*) AS n FROM trips')).n, 0);
});

await test('owner removes Bob: Bob keeps a local copy marked access_lost and stops syncing it', async () => {
  const { cloud, da, db, tripUuid } = await aliceAndBob(); await sync(db, cloud, B); const bt = (await db.getFirstAsync('SELECT id FROM trips')).id;
  const own = await repo.createPoi(db, { tripId: bt, title: 'Bob private memory', note: '', lat: 1, lng: 1 }); await sync(db, cloud, B);
  await groups.removeMember(cloud.client(A), tripUuid, B);
  await repo.createPoi(db, { tripId: bt, title: 'Written after removal', note: '', lat: 1, lng: 1 });
  cloud.log.length = 0; const r = await sync(db, cloud, B); assert.equal(r.p.lostAccess, 1);
  const t = await db.getFirstAsync('SELECT access_lost FROM trips'); assert.equal(t.access_lost, 1);
  assert.equal((await db.getFirstAsync('SELECT COUNT(*) AS n FROM pois')).n, 3); // Alice's cafe + 2 of Bob's, nothing deleted
  assert.equal(cloud.log.filter((l) => l[0] === 'upsert').length, 0, 'no writes for a trip I lost');
  const again = await sync(db, cloud, B); assert.deepEqual(again.p.errors, []); assert.equal(again.p.lostAccess, 0);
});

await test('owner deletes the trip: members lose access but keep their local copy', async () => {
  const { cloud, da, db } = await aliceAndBob(); await sync(db, cloud, B);
  await repo.deleteTrip(da, 1); await sync(da, cloud, A); assert.equal(cloud.trips.size, 0);
  const r = await sync(db, cloud, B); assert.equal(r.p.lostAccess, 1); assert.equal((await db.getFirstAsync('SELECT COUNT(*) AS n FROM trips')).n, 1);
});

await test('invalid and reused codes surface as typed errors', async () => {
  const { cloud, code } = await aliceAndBob();
  await assert.rejects(() => groups.joinTrip(cloud.client(C), 'AAAAAAAAAA'), (e) => e.kind === 'invalid_invite');
  await assert.rejects(() => groups.createInvite(cloud.client(B), '1'.repeat(32)), (e) => e.kind === 'forbidden');
  assert.equal(groups.formatInviteCode(code.toLowerCase()), `${code.slice(0, 5)}-${code.slice(5)}`);
});

await test('switching account on a device with a shared server: own data gets fresh ids, no ownership clash', async () => {
  const { cloud, da } = await aliceAndBob(); const before = (await da.getFirstAsync('SELECT uuid FROM trips')).uuid;
  const r = await sync(da, cloud, C); assert.deepEqual(r.s.errors, []); assert.deepEqual(cloud.rejected, []);
  const after = (await da.getFirstAsync('SELECT uuid FROM trips')).uuid; assert.notEqual(after, before);
  assert.equal(cloud.trips.size, 2, 'Alice\'s original trip is untouched and Carol has her own copy');
  assert.ok(cloud.isOwner(C, after)); assert.ok(cloud.isOwner(A, before));
});

await test('account switch drops data pulled from friends, then pulls again if the new account is a member', async () => {
  const { cloud, db } = await aliceAndBob(); await sync(db, cloud, B);
  const own = await repo.createTrip(db, 'Bob solo', ''); await repo.createPoi(db, { tripId: own, title: 'solo spot', note: '', lat: 1, lng: 1 });
  const rc = await sync(db, cloud, C); assert.deepEqual(rc.s.errors, []);
  const titles = (await db.getAllAsync('SELECT name FROM trips ORDER BY name')).map((t) => t.name); assert.deepEqual(titles, ['Bob solo']);
  assert.equal((await db.getFirstAsync('SELECT COUNT(*) AS n FROM pois WHERE author_id IS NOT NULL')).n, 0);
});

await test('restoring after a reinstall also returns trips shared with me, with authors', async () => {
  const { cloud, da, db } = await aliceAndBob(); await sync(db, cloud, B); const bt = (await db.getFirstAsync('SELECT id FROM trips')).id;
  await repo.createPoi(db, { tripId: bt, title: 'Bob view', note: '', lat: 1, lng: 1 }); await addPoints(db, bt, 1, 10, 500000); await sync(db, cloud, B);
  const fresh = new FakeDb(); files.clear(); const r = await restore.restoreFromCloud(fresh, cloud.client(B), B); assert.deepEqual(r.errors, []); assert.equal(r.trips, 1);
  const t = await fresh.getFirstAsync('SELECT * FROM trips'); assert.equal(t.owner_id, hex(A));
  assert.equal((await fresh.getFirstAsync('SELECT COUNT(*) AS n FROM pois WHERE author_id IS NULL')).n, 1, 'my own place restored as mine');
  assert.equal((await fresh.getFirstAsync('SELECT COUNT(*) AS n FROM pois WHERE author_id = ?', hex(A))).n, 1);
  assert.equal((await fresh.getFirstAsync('SELECT COUNT(*) AS n FROM track_points WHERE author_id IS NULL')).n, 10);
  assert.equal((await fresh.getFirstAsync('SELECT COUNT(*) AS n FROM track_points WHERE author_id = ?', hex(A))).n, 30);
  const s = await engine.runSync(fresh, cloud.client(B), B); assert.deepEqual(s.errors, []); assert.deepEqual(cloud.rejected, []);
});

await test('a solo trip is not treated as shared, and a network failure leaves the local data intact', async () => {
  const cloud = newCloud(); const d = new FakeDb(); const t = await repo.createTrip(d, 'Solo', ''); await addPoints(d, t, 1, 5); await sync(d, cloud, A); cloud.log.length = 0;
  await sync(d, cloud, A); assert.equal(cloud.log.filter((l) => l[1] === 'pois' && l[0] === 'select').length, 0, 'no content pull for a solo trip');
  cloud.failNext = (w) => w === 'select:trips'; const r = await pull.pullSharedTrips(d, cloud.client(A), A); assert.ok(r.errors.length >= 1); cloud.failNext = null;
  assert.equal((await d.getFirstAsync('SELECT COUNT(*) AS n FROM track_points')).n, 5);
});

await test('a trip whose id already belongs to another account is uploaded as a new copy (data from an old account switch)', async () => {
  const { cloud, da, tripUuid } = await aliceAndBob();
  // Bob's phone holds a trip that was first uploaded under Alice's account: same id, local copy marked "not uploaded".
  const db = new FakeDb(); const t = await repo.createTrip(db, 'Old phone trip', ''); await db.runAsync('UPDATE trips SET uuid = ? WHERE id = ?', tripUuid, t);
  const p = await repo.createPoi(db, { tripId: t, title: 'Spot', note: '', lat: 1, lng: 1 }); await addPoints(db, t, 1, 20); await addMedia(db, t, 'p.jpg');
  const r = await sync(db, cloud, C);
  assert.deepEqual(r.s.errors, [], JSON.stringify(r.s.errors)); assert.equal(r.s.reidentified, 1);
  const local = await db.getFirstAsync('SELECT * FROM trips'); assert.notEqual(local.uuid, tripUuid); assert.equal(local.on_server, 1); assert.equal(local.dirty, 0);
  assert.ok(cloud.isOwner(C, local.uuid), 'Carol owns the new copy'); assert.ok(cloud.isOwner(A, tripUuid), "Alice's trip is untouched");
  assert.equal(cloud.trips.size, 2); assert.equal([...cloud.pois.values()].filter((x) => x.title === 'Spot').length, 1);
  assert.equal([...cloud.points.values()].filter((x) => norm(x.trip_id) === local.uuid).length, 20);
  assert.equal((await engine.getPendingCounts(db)).records, 0);
  const again = await sync(db, cloud, C); assert.equal(again.s.reidentified, 0); assert.deepEqual(again.s.errors, []);
});

await test('a permission failure on a trip I can see is reported, not "healed" into a duplicate', async () => {
  const { cloud, db } = await aliceAndBob(); await sync(db, cloud, B);
  // Pretend this trip, which Alice owns and Bob only belongs to, is marked as Bob's own and changed.
  await db.runAsync('UPDATE trips SET owner_id = NULL, dirty = 1');
  const r = await sync(db, cloud, B);
  assert.equal(r.s.reidentified, 0); assert.ok(r.s.errors.some((e) => /row-level security/.test(e)), JSON.stringify(r.s.errors)); assert.equal(cloud.trips.size, 1);
});

await test('a removed member who joins again gets syncing back, with what was added meanwhile', async () => {
  const { cloud, da, db, tripUuid } = await aliceAndBob(); await sync(db, cloud, B);
  await groups.removeMember(cloud.client(A), tripUuid, B); await sync(db, cloud, B);
  assert.equal((await db.getFirstAsync('SELECT access_lost FROM trips')).access_lost, 1);
  const ta = (await da.getFirstAsync('SELECT id FROM trips')).id; await repo.createPoi(da, { tripId: ta, title: 'Added while Bob was out', note: '', lat: 2, lng: 2 }); await sync(da, cloud, A);
  const code = await groups.createInvite(cloud.client(A), tripUuid); await groups.joinTrip(cloud.client(B), code);
  const r = await sync(db, cloud, B); assert.deepEqual(r.p.errors, []); assert.deepEqual(r.s.errors, []);
  assert.equal((await db.getFirstAsync('SELECT access_lost FROM trips')).access_lost, 0);
  assert.ok(await db.getFirstAsync("SELECT 1 FROM pois WHERE title = 'Added while Bob was out'"));
});


// ── trip plan ─────────────────────────────────────────────────────────────────────────────────
const stopIn = (title, extra = {}) => ({ kind: 'poi', title, note: '', lat: 18.8, lng: 98.9, plannedAt: null, ...extra });
const planOf = (db) => db.getAllAsync('SELECT title, kind, position, done_at, done_by, done_dirty, dirty, on_server, planned_at FROM plan_stops ORDER BY position');
async function planned() {
  const x = await aliceAndBob();
  await repo.createPlanStop(x.da, x.t, stopIn('Start', { kind: 'start', plannedAt: Date.UTC(2026, 11, 30, 1, 0) }));
  await repo.createPlanStop(x.da, x.t, stopIn('Meet at the cafe', { kind: 'meetup' }));
  await repo.createPlanStop(x.da, x.t, stopIn('Fuel', { kind: 'fuel', lat: 19, lng: 99 }));
  return x;
}
await test('plan: the owner plans offline; it uploads in order with planned times; nothing left pending', async () => {
  const { cloud, da } = await planned();
  assert.equal((await engine.getPendingCounts(da)).records, 3);
  const r = await sync(da, cloud, A); assert.deepEqual(r.s.errors, []); assert.equal(r.s.plan, 3);
  const server = [...cloud.plan_stops.values()].sort((a, b) => a.position - b.position);
  assert.deepEqual(server.map((x) => [x.title, x.position, x.kind]), [['Start', 0, 'start'], ['Meet at the cafe', 1, 'meetup'], ['Fuel', 2, 'fuel']]);
  assert.equal(server[0].planned_at, '2026-12-30T01:00:00.000Z'); assert.equal(server[1].planned_at, null);
  assert.equal((await engine.getPendingCounts(da)).records, 0);
  cloud.log.length = 0; await sync(da, cloud, A); assert.equal(cloud.log.filter((l) => l[0] === 'upsert' && l[1] === 'plan_stops').length, 0, 'nothing is uploaded twice');
});
await test('plan: a member receives the plan in order and cannot change it', async () => {
  const { cloud, da, db } = await planned(); await sync(da, cloud, A);
  const r = await sync(db, cloud, B); assert.deepEqual(r.p.errors, []); assert.deepEqual(r.s.errors, []);
  const got = await planOf(db); assert.deepEqual(got.map((x) => x.title), ['Start', 'Meet at the cafe', 'Fuel']);
  assert.ok(got.every((x) => x.dirty === 0 && x.on_server === 1 && x.done_at === null));
  assert.equal(got[0].planned_at, Date.UTC(2026, 11, 30, 1, 0));
  const bt = (await db.getFirstAsync('SELECT id FROM trips')).id; const first = (await db.getFirstAsync('SELECT id FROM plan_stops ORDER BY position')).id;
  const reason = async (fn) => { try { await fn(); return 'allowed'; } catch (e) { return e.reason; } };
  assert.equal(await reason(() => repo.createPlanStop(db, bt, stopIn('Bob idea'))), 'not_owner');
  assert.equal(await reason(() => repo.updatePlanStop(db, first, stopIn('hacked'))), 'not_owner');
  assert.equal(await reason(() => repo.deletePlanStop(db, first)), 'not_owner');
  assert.equal(await reason(() => repo.movePlanStop(db, first, 1)), 'not_owner');
  assert.deepEqual((await planOf(db)).map((x) => x.title), ['Start', 'Meet at the cafe', 'Fuel']);
  cloud.log.length = 0; await sync(db, cloud, B); assert.equal(cloud.log.filter((l) => l[0] === 'upsert' && l[1] === 'plan_stops').length, 0, 'a member never uploads plan stops');
});
await test('plan: edits, reordering and deletes by the owner reach the member; positions stay packed', async () => {
  const { cloud, da, db, t } = await planned(); await sync(da, cloud, A); await sync(db, cloud, B);
  const stops = await repo.listPlanStops(da, t);
  await repo.updatePlanStop(da, stops[1].id, stopIn('Meet at the temple', { kind: 'meetup', note: 'bring water', lat: 18.9, lng: 99 }));
  await repo.movePlanStop(da, stops[2].id, -1);   // Fuel before the meeting point
  await sync(da, cloud, A); await sync(db, cloud, B);
  let got = await planOf(db); assert.deepEqual(got.map((x) => x.title), ['Start', 'Fuel', 'Meet at the temple']);
  assert.equal((await db.getFirstAsync("SELECT note FROM plan_stops WHERE title = 'Meet at the temple'")).note, 'bring water');
  await repo.deletePlanStop(da, stops[0].id);
  assert.deepEqual((await repo.listPlanStops(da, t)).map((x) => x.position), [0, 1], 'positions are packed after a delete');
  assert.equal((await da.getAllAsync("SELECT 1 FROM pending_deletes WHERE kind = 'plan'")).length, 1);
  await sync(da, cloud, A); assert.equal(cloud.plan_stops.size, 2); await sync(db, cloud, B);
  got = await planOf(db); assert.deepEqual(got.map((x) => [x.title, x.position]), [['Fuel', 0], ['Meet at the temple', 1]]);
  assert.equal((await da.getAllAsync('SELECT 1 FROM pending_deletes')).length, 0);
});
await test('plan: a stop added and deleted before the first sync never reaches the server', async () => {
  const { cloud, da, t } = await aliceAndBob(); const id = await repo.createPlanStop(da, t, stopIn('Oops'));
  await repo.deletePlanStop(da, id); assert.equal((await da.getAllAsync('SELECT 1 FROM pending_deletes')).length, 0);
  await sync(da, cloud, A); assert.equal(cloud.plan_stops.size, 0);
});
await test('plan: anyone in the trip ticks a stop; the owner sees who; ticks made offline are sent later', async () => {
  const { cloud, da, db } = await planned(); await sync(da, cloud, A); await sync(db, cloud, B);
  const bobStop = (await db.getFirstAsync("SELECT id FROM plan_stops WHERE title = 'Meet at the cafe'")).id;
  await repo.setPlanStopDone(db, bobStop, true);
  assert.equal((await engine.getPendingCounts(db)).records, 1);
  assert.equal([...cloud.plan_stops.values()].filter((x) => x.done_at).length, 0, 'not sent yet');
  await sync(db, cloud, B);
  const server = [...cloud.plan_stops.values()].find((x) => x.title === 'Meet at the cafe');
  assert.ok(server.done_at); assert.equal(norm(server.done_by), norm(B));
  assert.equal((await db.getFirstAsync('SELECT done_by, done_dirty FROM plan_stops WHERE id = ?', bobStop)).done_dirty, 0);
  await sync(da, cloud, A);
  const seenByAlice = await da.getFirstAsync("SELECT done_at, done_by FROM plan_stops WHERE title = 'Meet at the cafe'");
  assert.ok(seenByAlice.done_at); assert.equal(seenByAlice.done_by, hex(B), 'the owner sees that Bob ticked it');
  assert.equal((await db.getFirstAsync('SELECT done_by FROM plan_stops WHERE id = ?', bobStop)).done_by, null, 'my own tick has no name');
  const aliceStop = (await da.getFirstAsync("SELECT id FROM plan_stops WHERE title = 'Start'")).id;
  await repo.setPlanStopDone(da, aliceStop, true); await sync(da, cloud, A); await sync(db, cloud, B);
  assert.equal((await db.getFirstAsync("SELECT done_by FROM plan_stops WHERE title = 'Start'")).done_by, hex(A));
  await repo.setPlanStopDone(db, bobStop, false); await sync(db, cloud, B);
  assert.equal([...cloud.plan_stops.values()].find((x) => x.title === 'Meet at the cafe').done_at, null, 'unticking works');
});
await test('plan: a tick that is not sent yet is not overwritten by what the server says', async () => {
  const { cloud, da, db } = await planned(); await sync(da, cloud, A); await sync(db, cloud, B);
  const id = (await db.getFirstAsync("SELECT id FROM plan_stops WHERE title = 'Fuel'")).id;
  await repo.setPlanStopDone(db, id, true);
  await pull.pullSharedTrips(db, cloud.client(B), B); // server still says "not done"
  const row = await db.getFirstAsync('SELECT done_at, done_dirty FROM plan_stops WHERE id = ?', id);
  assert.ok(row.done_at); assert.equal(row.done_dirty, 1);
});
await test('plan: the owner editing a stop does not undo a member tick', async () => {
  const { cloud, da, db, t } = await planned(); await sync(da, cloud, A); await sync(db, cloud, B);
  await repo.setPlanStopDone(db, (await db.getFirstAsync("SELECT id FROM plan_stops WHERE title = 'Fuel'")).id, true); await sync(db, cloud, B);
  const fuel = (await repo.listPlanStops(da, t))[2]; await repo.updatePlanStop(da, fuel.id, stopIn('Fuel and snacks', { kind: 'fuel' }));
  await sync(da, cloud, A);
  const server = [...cloud.plan_stops.values()].find((x) => x.title === 'Fuel and snacks');
  assert.ok(server.done_at, 'still ticked'); assert.equal(norm(server.done_by), norm(B));
});
await test('plan: a tick on a stop that was deleted meanwhile is dropped, not retried forever', async () => {
  const { cloud, da, db } = await planned(); await sync(da, cloud, A); await sync(db, cloud, B);
  const id = (await db.getFirstAsync("SELECT id FROM plan_stops WHERE title = 'Fuel'")).id; await repo.setPlanStopDone(db, id, true);
  for (const [k, v] of cloud.plan_stops) if (v.title === 'Fuel') cloud.plan_stops.delete(k);
  const r = await engine.runSync(db, cloud.client(B), B); assert.deepEqual(r.errors, []);
  assert.equal((await db.getFirstAsync('SELECT done_dirty FROM plan_stops WHERE id = ?', id)).done_dirty, 0);
});
await test('plan: reinstalling brings the plan back, for the owner and for a member', async () => {
  const { cloud, da, db } = await planned(); await sync(da, cloud, A); await sync(db, cloud, B);
  await repo.setPlanStopDone(db, (await db.getFirstAsync("SELECT id FROM plan_stops WHERE title = 'Start'")).id, true); await sync(db, cloud, B);
  const ownerPhone = new FakeDb(); files.clear(); const ro = await restore.restoreFromCloud(ownerPhone, cloud.client(A), A); assert.deepEqual(ro.errors, []);
  let got = await planOf(ownerPhone); assert.deepEqual(got.map((x) => x.title), ['Start', 'Meet at the cafe', 'Fuel']);
  assert.ok(got.every((x) => x.dirty === 0 && x.on_server === 1)); assert.equal(got[0].done_by, hex(B));
  cloud.log.length = 0; await sync(ownerPhone, cloud, A); assert.equal(cloud.log.filter((l) => l[0] === 'upsert' && l[1] === 'plan_stops').length, 0, 'restored stops are not uploaded again');
  const memberPhone = new FakeDb(); const rm = await restore.restoreFromCloud(memberPhone, cloud.client(B), B); assert.deepEqual(rm.errors, []);
  got = await planOf(memberPhone); assert.equal(got.length, 3); assert.equal(got[0].done_by, null, 'Bob ticked it himself');
});
await test('plan: signing in with another account uploads the plan as new copies and forgets old ticks', async () => {
  const { cloud, da, db } = await planned(); await sync(da, cloud, A); await sync(db, cloud, B);
  await repo.setPlanStopDone(db, (await db.getFirstAsync("SELECT id FROM plan_stops WHERE title = 'Start'")).id, true); await sync(db, cloud, B); await sync(da, cloud, A);
  const before = new Set([...cloud.plan_stops.keys()]);
  const r = await sync(da, cloud, C); assert.deepEqual(r.s.errors, []);
  const mine = [...cloud.plan_stops.entries()].filter(([k]) => !before.has(k));
  assert.equal(mine.length, 3, 'three new copies under Carol'); assert.ok(mine.every(([, v]) => norm(v.user_id) === norm(C) && v.done_at === null));
  assert.equal(cloud.plan_stops.size, 6, "Alice's plan is untouched");
});
await test('plan: a trip that clashed with another account is re-identified together with its plan', async () => {
  const { cloud, da, tripUuid } = await aliceAndBob(); await sync(da, cloud, A);
  const db = new FakeDb(); const t = await repo.createTrip(db, 'Old phone trip', ''); await db.runAsync('UPDATE trips SET uuid = ? WHERE id = ?', tripUuid, t);
  await repo.createPlanStop(db, t, stopIn('Spot'));
  await db.runAsync('UPDATE plan_stops SET dirty = 0, on_server = 1'); // it was uploaded earlier, under the other account
  const r = await sync(db, cloud, C); assert.deepEqual(r.s.errors, []); assert.equal(r.s.reidentified, 1);
  assert.equal([...cloud.plan_stops.values()].filter((x) => x.title === 'Spot').length, 1);
});
await test('plan: when a member loses access the plan stays on the phone but is not synced; the owner deleting the trip removes it for the owner', async () => {
  const { cloud, da, db, t, tripUuid } = await planned(); await sync(da, cloud, A); await sync(db, cloud, B);
  await groups.removeMember(cloud.client(A), tripUuid, B); await sync(db, cloud, B);
  assert.equal((await db.getFirstAsync('SELECT access_lost FROM trips')).access_lost, 1);
  assert.equal((await planOf(db)).length, 3);
  await repo.deleteTrip(da, t); assert.equal((await da.getAllAsync('SELECT 1 FROM plan_stops')).length, 0);
});
await test('plan: a plan holds at most 60 stops; bad input is refused', async () => {
  const { da, t } = await aliceAndBob(); const reason = async (fn) => { try { await fn(); return 'allowed'; } catch (e) { return e.reason; } };
  for (let i = 0; i < 60; i++) await repo.createPlanStop(da, t, stopIn(`s${i}`));
  assert.equal(await reason(() => repo.createPlanStop(da, t, stopIn('one more'))), 'too_many');
  const d2 = new FakeDb(); const t2 = await repo.createTrip(d2, 'x', '');
  assert.equal(await reason(() => repo.createPlanStop(d2, t2, stopIn('  '))), 'title');
  assert.equal(await reason(() => repo.createPlanStop(d2, t2, stopIn('a', { kind: 'beach' }))), 'kind');
  assert.equal(await reason(() => repo.createPlanStop(d2, t2, stopIn('a', { lat: 120 }))), 'location');
  assert.equal(await reason(() => repo.createPlanStop(d2, 999, stopIn('a'))), 'not_found');
});


// ── place types ───────────────────────────────────────────────────────────────────────────────
const sunset = { nameTh: 'จุดชมพระอาทิตย์ตก', nameEn: 'Sunset spot', emoji: '🌇', color: '#e8590c' };
const typesOf = (db, owner) => db.getAllAsync('SELECT uuid, name, name_th, name_en, emoji, color, dirty, on_server FROM poi_types WHERE owner_id IS ? ORDER BY position, id', owner);
const placeType = (db, title) => db.getFirstAsync('SELECT type FROM pois WHERE title = ?', title).then((r) => r?.type);
async function withSunset() {
  const x = await aliceAndBob();
  const typeId = await repo.createPoiType(x.da, sunset); const uuid = (await repo.listPoiTypes(x.da, null))[0].uuid;
  await repo.createPoi(x.da, { tripId: x.t, title: 'Hilltop', note: '', lat: 1, lng: 1, type: uuid });
  await sync(x.da, x.cloud, A);
  return { ...x, typeId, uuid };
}
await test('types: the owner makes a type and uses it; a friend sees the type and the place with its type', async () => {
  const { cloud, db, uuid } = await withSunset();
  const r = await sync(db, cloud, B); assert.deepEqual(r.p.errors, []); assert.deepEqual(r.s.errors, []);
  const got = await typesOf(db, hex(A)); assert.deepEqual(got.map((t) => [t.uuid, t.name, t.name_th, t.name_en, t.emoji, t.color]), [[uuid, 'จุดชมพระอาทิตย์ตก', 'จุดชมพระอาทิตย์ตก', 'Sunset spot', '🌇', '#e8590c']]);
  assert.equal(await placeType(db, 'Hilltop'), uuid);
  assert.deepEqual(await typesOf(db, null), [], 'my own list stays empty');
});
await test('types: a friend can pick the owner type for their own place, and the owner sees it; the friend never uploads types', async () => {
  const { cloud, da, db, uuid } = await withSunset(); await sync(db, cloud, B);
  const bt = (await db.getFirstAsync('SELECT id FROM trips')).id;
  await repo.createPoi(db, { tripId: bt, title: 'Bob spot', note: '', lat: 2, lng: 2, type: uuid });
  cloud.log.length = 0; await sync(db, cloud, B);
  assert.equal(cloud.log.filter((l) => l[0] === 'upsert' && l[1] === 'poi_types').length, 0);
  await sync(da, cloud, A); assert.equal(await placeType(da, 'Bob spot'), uuid);
  assert.equal((await repo.listPoiTypes(da, null))[0].uuid, uuid, "Alice resolves it with her own list");
});
await test('types: renaming or recolouring reaches friends, and the places keep pointing at it', async () => {
  const { cloud, da, db, typeId, uuid } = await withSunset(); await sync(db, cloud, B);
  await repo.updatePoiType(da, typeId, { nameTh: 'ช่วงแสงทอง', nameEn: 'Golden hour', emoji: '🌅', color: '#f08c00' }); await sync(da, cloud, A); await sync(db, cloud, B);
  assert.deepEqual((await typesOf(db, hex(A))).map((t) => [t.uuid, t.name_th, t.name_en, t.emoji, t.color]), [[uuid, 'ช่วงแสงทอง', 'Golden hour', '🌅', '#f08c00']]);
  assert.equal(await placeType(db, 'Hilltop'), uuid);
});
await test('types: deleting a type makes the owner places general and removes it for friends; their places then resolve to general', async () => {
  const { cloud, da, db, typeId, uuid } = await withSunset(); await sync(db, cloud, B);
  const bt = (await db.getFirstAsync('SELECT id FROM trips')).id; await repo.createPoi(db, { tripId: bt, title: 'Bob spot', note: '', lat: 2, lng: 2, type: uuid }); await sync(db, cloud, B); await sync(da, cloud, A);
  await repo.deletePoiType(da, typeId);
  assert.equal(await placeType(da, 'Hilltop'), null, 'my place is general now'); assert.equal((await da.getAllAsync("SELECT 1 FROM pending_deletes WHERE kind = 'poitype'")).length, 1);
  await sync(da, cloud, A); assert.equal(cloud.poi_types.size, 0); assert.equal([...cloud.pois.values()].find((p) => p.title === 'Hilltop').type, null);
  await sync(db, cloud, B);
  assert.deepEqual(await typesOf(db, hex(A)), []); assert.equal(await placeType(db, 'Bob spot'), uuid, "Bob's place still names the id; it shows as general because nothing matches");
  const { resolvePoiType } = await R('lib/poi-types.ts'); assert.equal(resolvePoiType(uuid, await repo.listPoiTypes(db, hex(A))).kind, 'general');
});
await test('types: someone outside the owner trips gets nothing; leaving or being removed drops the owner list', async () => {
  const { cloud, da, db, tripUuid } = await withSunset(); await sync(db, cloud, B);
  const carol = new FakeDb(); const rc = await sync(carol, cloud, C); assert.deepEqual(rc.p.errors, []); assert.deepEqual(await typesOf(carol, hex(A)), []);
  await groups.removeMember(cloud.client(A), tripUuid, B); await sync(db, cloud, B);
  assert.equal((await db.getFirstAsync('SELECT access_lost FROM trips')).access_lost, 1); assert.deepEqual(await typesOf(db, hex(A)), []);
});
await test('types: a type made and deleted before the first sync never reaches the server; a synced one is deleted there', async () => {
  const { cloud, da } = await aliceAndBob();
  const id = await repo.createPoiType(da, sunset); await repo.deletePoiType(da, id);
  assert.equal((await da.getAllAsync('SELECT 1 FROM pending_deletes')).length, 0); await sync(da, cloud, A); assert.equal(cloud.poi_types.size, 0);
  const id2 = await repo.createPoiType(da, sunset); await sync(da, cloud, A); assert.equal(cloud.poi_types.size, 1);
  await repo.deletePoiType(da, id2); await sync(da, cloud, A); assert.equal(cloud.poi_types.size, 0); assert.equal((await da.getAllAsync('SELECT 1 FROM pending_deletes')).length, 0);
});
await test('types: reinstalling brings back my types and, for a member, the owner types', async () => {
  const { cloud, da, db, uuid } = await withSunset(); await sync(db, cloud, B);
  const a2 = new FakeDb(); files.clear(); const ra = await restore.restoreFromCloud(a2, cloud.client(A), A); assert.deepEqual(ra.errors, []);
  const mine = await typesOf(a2, null); assert.deepEqual(mine.map((t) => [t.uuid, t.name_th, t.name_en, t.dirty, t.on_server]), [[uuid, 'จุดชมพระอาทิตย์ตก', 'Sunset spot', 0, 1]]);
  cloud.log.length = 0; await sync(a2, cloud, A); assert.equal(cloud.log.filter((l) => l[0] === 'upsert' && l[1] === 'poi_types').length, 0, 'restored types are not uploaded again');
  const b2 = new FakeDb(); const rb = await restore.restoreFromCloud(b2, cloud.client(B), B); assert.deepEqual(rb.errors, []);
  assert.deepEqual((await typesOf(b2, hex(A))).map((t) => t.uuid), [uuid]); assert.deepEqual(await typesOf(b2, null), []);
  assert.equal(await placeType(b2, 'Hilltop'), uuid);
});
await test('types: a type deleted here that is still waiting to be deleted on the server is not brought back by a restore', async () => {
  const { cloud, da, typeId, uuid } = await withSunset(); await repo.deletePoiType(da, typeId);
  const r = await restore.restoreFromCloud(da, cloud.client(A), A); assert.deepEqual(r.errors, []); assert.deepEqual(await typesOf(da, null), []);
});
await test('types: signing in with another account gives my types new ids and my places follow', async () => {
  const { cloud, da, uuid } = await withSunset();
  const r = await sync(da, cloud, C); assert.deepEqual(r.s.errors, []);
  const mine = await typesOf(da, null); assert.equal(mine.length, 1); assert.notEqual(mine[0].uuid, uuid);
  assert.equal(await placeType(da, 'Hilltop'), mine[0].uuid, 'the place follows its type');
  const carol = [...cloud.poi_types.values()].filter((t) => norm(t.user_id) === norm(C)); assert.deepEqual(carol.map((t) => norm(t.id)), [mine[0].uuid]);
  assert.equal(cloud.poi_types.size, 2, "Alice's own type is untouched");
});
await test('types: at most 30 of my own, names and colours are checked, hidden built-ins are remembered', async () => {
  const d = new FakeDb(); const reason = async (fn) => { try { await fn(); return 'allowed'; } catch (e) { return e.reason; } };
  for (let i = 0; i < 30; i++) await repo.createPoiType(d, { ...sunset, nameTh: '', nameEn: `t${i}` });
  assert.equal(await reason(() => repo.createPoiType(d, sunset)), 'too_many');
  const d2 = new FakeDb();
  assert.equal(await reason(() => repo.createPoiType(d2, { ...sunset, nameTh: ' ', nameEn: '' })), 'name'); assert.equal(await reason(() => repo.createPoiType(d2, { ...sunset, color: 'red' })), 'color');
  assert.equal(await reason(() => repo.createPoiType(d2, { ...sunset, emoji: '' })), 'emoji');
  assert.equal(await reason(() => repo.updatePoiType(d2, 999, sunset)), 'not_found'); assert.equal(await reason(() => repo.deletePoiType(d2, 999)), 'not_found');
  assert.deepEqual(await repo.getHiddenBuiltins(d2), []); await repo.setHiddenBuiltins(d2, ['food', 'fuel']); assert.deepEqual(await repo.getHiddenBuiltins(d2), ['food', 'fuel']);
  await repo.setHiddenBuiltins(d2, []); assert.deepEqual(await repo.getHiddenBuiltins(d2), []);
});
await test('types: editing a place keeps its type unless a new one is chosen', async () => {
  const d = new FakeDb(); const t = await repo.createTrip(d, 'T', ''); const p = await repo.createPoi(d, { tripId: t, title: 'A', note: '', lat: 1, lng: 1, type: 'cafe' });
  await repo.updatePoi(d, p, { title: 'A2', note: '', lat: 1, lng: 1 }); assert.equal(await placeType(d, 'A2'), 'cafe');
  await repo.updatePoi(d, p, { title: 'A2', note: '', lat: 1, lng: 1, type: 'viewpoint' }); assert.equal(await placeType(d, 'A2'), 'viewpoint');
  await repo.updatePoi(d, p, { title: 'A2', note: '', lat: 1, lng: 1, type: null }); assert.equal(await placeType(d, 'A2'), null);
});

await test('type names: both names travel to friends; each person resolves the name in their own language; one language fills in for the other', async () => {
  const { cloud, da, db, uuid } = await withSunset(); await sync(db, cloud, B);
  const { resolvePoiType } = await R('lib/poi-types.ts'); const { customTypesOf, typeLabel } = await R('lib/poi-types-ui.ts');
  const t = (k) => k; const list = customTypesOf(await repo.listPoiTypes(db, hex(A)));
  const custom = resolvePoiType(uuid, list);
  assert.equal(typeLabel(custom, t, 'th'), 'จุดชมพระอาทิตย์ตก'); assert.equal(typeLabel(custom, t, 'en'), 'Sunset spot');
  // the owner keeps only an English name: Thai screens show it too
  const typeId = (await repo.listPoiTypes(da, null))[0].id;
  await repo.updatePoiType(da, typeId, { nameTh: '', nameEn: 'Sunset spot', emoji: '🌇', color: '#e8590c' }); await sync(da, cloud, A); await sync(db, cloud, B);
  const only = resolvePoiType(uuid, customTypesOf(await repo.listPoiTypes(db, hex(A))));
  assert.equal(typeLabel(only, t, 'th'), 'Sunset spot'); assert.equal(typeLabel(only, t, 'en'), 'Sunset spot');
  assert.equal((await typesOf(db, hex(A)))[0].name, 'Sunset spot');
  assert.equal(typeLabel(resolvePoiType('cafe', []), (k) => k, 'th'), 'poitype.cafe', 'built-in types still use the translations');
});
await test('type names: a name saved before names had two languages is sorted by its letters when the phone is updated', async () => {
  const { backfillTypeNames } = await R('db/schema.ts');
  const d = new FakeDb(5);
  d.db.exec("INSERT INTO poi_types (uuid, owner_id, name, emoji, color, created_at) VALUES ('u1', NULL, 'จุดชมวิว', 'x', '#112233', 1), ('u2', NULL, 'Sunset spot', 'x', '#112233', 2), ('u3', NULL, 'Wat วัด', 'x', '#112233', 3)");
  d.db.exec(MIGRATION_V6_SQL); await backfillTypeNames(d);
  const rows = await d.getAllAsync('SELECT uuid, name_th, name_en FROM poi_types ORDER BY id');
  assert.deepEqual(rows.map((r) => [r.uuid, r.name_th, r.name_en]), [['u1', 'จุดชมวิว', null], ['u2', null, 'Sunset spot'], ['u3', 'Wat วัด', null]]);
  await d.runAsync("UPDATE poi_types SET name_en = 'Viewpoint' WHERE uuid = 'u1'"); await backfillTypeNames(d);
  assert.equal((await d.getFirstAsync("SELECT name_en FROM poi_types WHERE uuid = 'u1'")).name_en, 'Viewpoint', 'names that exist are not touched');
});

await test('departure: the owner sets a time and reminders; they reach the member; editing and clearing are followed', async () => {
  const { cloud, da, db, t } = await aliceAndBob();
  const dep = Date.UTC(2027, 0, 10, 2, 0);
  await repo.updateTrip(da, t, 'Chiang Mai', 'north', { departAt: dep, remindOffsets: [10, 1440, 60, 60] });
  const mine = await da.getFirstAsync('SELECT depart_at, remind_offsets, dirty FROM trips'); assert.equal(mine.depart_at, dep); assert.equal(mine.remind_offsets, '1440,60,10'); assert.equal(mine.dirty, 1);
  await sync(da, cloud, A);
  const server = [...cloud.trips.values()][0]; assert.equal(server.depart_at, '2027-01-10T02:00:00.000Z'); assert.deepEqual(server.remind_offsets, [1440, 60, 10]);
  const r = await sync(db, cloud, B); assert.deepEqual(r.p.errors, []);
  const got = await db.getFirstAsync('SELECT depart_at, remind_offsets, remind_muted FROM trips'); assert.equal(got.depart_at, dep); assert.equal(got.remind_offsets, '1440,60,10'); assert.equal(got.remind_muted, 0);
  await repo.setRemindMuted(db, (await db.getFirstAsync('SELECT id FROM trips')).id, true);
  await repo.updateTrip(da, t, 'Chiang Mai', 'north', { departAt: dep + 3600_000, remindOffsets: [30] }); await sync(da, cloud, A); await sync(db, cloud, B);
  const later = await db.getFirstAsync('SELECT depart_at, remind_offsets, remind_muted FROM trips'); assert.equal(later.depart_at, dep + 3600_000); assert.equal(later.remind_offsets, '30'); assert.equal(later.remind_muted, 1, "Bob's own mute is kept");
  await repo.updateTrip(da, t, 'Chiang Mai', 'north', { departAt: null, remindOffsets: [30] }); await sync(da, cloud, A); await sync(db, cloud, B);
  const cleared = await db.getFirstAsync('SELECT depart_at, remind_offsets FROM trips'); assert.equal(cleared.depart_at, null); assert.equal(cleared.remind_offsets, '', 'reminders are dropped with the departure time');
});
await test('departure: a member cannot edit it; reinstalling brings it back for the owner and a member; the mute is not synced', async () => {
  const { cloud, da, db, t } = await aliceAndBob();
  const dep = Date.UTC(2027, 0, 10, 2, 0);
  await repo.updateTrip(da, t, 'Chiang Mai', 'north', { departAt: dep, remindOffsets: [60] }); await sync(da, cloud, A); await sync(db, cloud, B);
  const bt = (await db.getFirstAsync('SELECT id FROM trips')).id; await repo.setRemindMuted(db, bt, true); cloud.log.length = 0; await sync(db, cloud, B);
  assert.equal(cloud.log.filter((l) => l[0] === 'upsert' && l[1] === 'trips').length, 0, 'a member never uploads the trip');
  files.clear(); const ownerPhone = new FakeDb(); const ro = await restore.restoreFromCloud(ownerPhone, cloud.client(A), A); assert.deepEqual(ro.errors, []);
  assert.deepEqual(await ownerPhone.getFirstAsync('SELECT depart_at, remind_offsets, remind_muted FROM trips'), { depart_at: dep, remind_offsets: '60', remind_muted: 0 });
  files.clear(); const memberPhone = new FakeDb(); const rm = await restore.restoreFromCloud(memberPhone, cloud.client(B), B); assert.deepEqual(rm.errors, []);
  assert.deepEqual(await memberPhone.getFirstAsync('SELECT depart_at, remind_offsets, remind_muted FROM trips'), { depart_at: dep, remind_offsets: '60', remind_muted: 0 });
});
await test('pictures: a friend uploaded picture path arrives with the member list and follows changes', async () => {
  const { cloud, db } = await aliceAndBob();
  cloud.profiles.get(hex(A)).avatar_path = `${A}/avatar.jpg`; cloud.profiles.get(hex(A)).avatar_url = 'https://lh3.googleusercontent.com/a';
  await sync(db, cloud, B);
  const alice = await db.getFirstAsync('SELECT avatar_path, avatar_url FROM trip_members_local WHERE user_id = ?', hex(A));
  assert.deepEqual(alice, { avatar_path: `${A}/avatar.jpg`, avatar_url: 'https://lh3.googleusercontent.com/a' });
  cloud.profiles.get(hex(A)).avatar_path = null; await sync(db, cloud, B);
  assert.equal((await db.getFirstAsync('SELECT avatar_path FROM trip_members_local WHERE user_id = ?', hex(A))).avatar_path, null, 'removing the picture is followed');
});
console.log(`\n${passed} passed`);
