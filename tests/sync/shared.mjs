import './hooks.mjs';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { files, File } from './stubs.mjs';
import { Cloud } from './cloud.mjs';

const R = (p) => import(new URL('../../src/' + p, import.meta.url).href);
const { MIGRATION_V1_SQL, MIGRATION_V2_SQL, MIGRATION_V3_SQL } = await R('db/schema.ts');
const repo = await R('db/repo.ts'); const engine = await R('sync/engine.ts'); const pull = await R('sync/pull.ts'); const restore = await R('sync/restore.ts'); const groups = await R('sync/groups.ts');

class FakeDb {
  constructor(upto = 3) { this.db = new DatabaseSync(':memory:'); this.db.exec('PRAGMA foreign_keys = ON'); this.db.exec(MIGRATION_V1_SQL); if (upto >= 2) this.db.exec(MIGRATION_V2_SQL); if (upto >= 3) this.db.exec(MIGRATION_V3_SQL); }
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
  const d = new FakeDb(2); await repo.createTrip(d, 'Old', ''); d.db.exec("INSERT INTO pending_deletes (kind, uuid, remote_path) VALUES ('media','abc','p/x.jpg'), ('trip','def',NULL)");
  d.db.exec(MIGRATION_V3_SQL);
  assert.equal((await d.getFirstAsync('SELECT owner_id, access_lost, pulled_at FROM trips')).owner_id, null);
  const pd = await d.getAllAsync('SELECT kind, uuid, remote_path FROM pending_deletes ORDER BY id'); assert.deepEqual(pd.map((r) => r.kind), ['media', 'trip']);
  d.db.exec("INSERT INTO pending_deletes (kind, uuid) VALUES ('leave','zzz')"); // the new kind is allowed
  assert.equal((await d.getFirstAsync('SELECT COUNT(*) AS n FROM trip_members_local')).n, 0);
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

console.log(`\n${passed} passed`);
