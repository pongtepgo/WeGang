import './hooks.mjs';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { files } from './stubs.mjs';

const R = (p) => import(new URL('../../src/' + p, import.meta.url).href);
const { MIGRATION_V1_SQL, MIGRATION_V2_SQL, MIGRATION_V3_SQL, MIGRATION_V4_SQL, MIGRATION_V5_SQL, MIGRATION_V6_SQL, MIGRATION_V7_SQL, MIGRATION_V8_SQL } = await R('db/schema.ts');
const repo = await R('db/repo.ts');
const engine = await R('sync/engine.ts');

// ── expo-sqlite look-alike on node:sqlite ──
class FakeDb {
  constructor() { this.db = new DatabaseSync(':memory:'); this.db.exec('PRAGMA foreign_keys = ON'); }
  args(p) { return p.length === 1 && Array.isArray(p[0]) ? p[0] : p; }
  async execAsync(sql) { this.db.exec(sql); }
  async runAsync(sql, ...p) { const r = this.db.prepare(sql).run(...this.args(p)); return { lastInsertRowId: Number(r.lastInsertRowid), changes: r.changes }; }
  async getAllAsync(sql, ...p) { return this.db.prepare(sql).all(...this.args(p)); }
  async getFirstAsync(sql, ...p) { return this.db.prepare(sql).get(...this.args(p)) ?? null; }
  async withTransactionAsync(fn) { this.db.exec('BEGIN'); try { await fn(); this.db.exec('COMMIT'); } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
}

// ── fake Supabase server with the constraints Postgres would enforce ──
class FakeServer {
  constructor(userId) { this.userId = userId; this.tables = { trips: new Map(), pois: new Map(), media: new Map(), track_points: new Map(), plan_stops: new Map(), poi_types: new Map() }; this.objects = new Map(); this.calls = []; this.failOn = null; }
  norm(id) { return String(id).replace(/-/g, '').toLowerCase(); }
  client() {
    const s = this;
    const maybeFail = (what) => { if (s.failOn && s.failOn(what)) return { error: { message: 'Network request failed' } }; return null; };
    return {
      from(table) {
        return {
          async upsert(rows, opts) {
            s.calls.push(['upsert', table, rows.length]);
            const f = maybeFail(`upsert:${table}`); if (f) return f;
            const keyOf = (r) => table === 'track_points' ? `${s.norm(r.trip_id)}|${r.session}|${r.ts}` : s.norm(r.id);
            const seen = new Set();
            for (const r of rows) { const k = keyOf(r); if (seen.has(k)) return { error: { message: 'ON CONFLICT DO UPDATE command cannot affect row a second time' } }; seen.add(k); }
            for (const r of rows) {
              if (table !== 'trips' && !s.tables.trips.has(s.norm(r.trip_id))) return { error: { message: 'violates foreign key constraint' } };
              s.tables[table].set(keyOf(r), { ...r });
            }
            return { error: null };
          },
          delete() { return { async eq(col, val) { s.calls.push(['delete', table]); const f = maybeFail(`delete:${table}`); if (f) return f;
            const k = s.norm(val); s.tables[table].delete(k);
            if (table === 'trips') for (const t of ['pois', 'media', 'track_points']) for (const [kk, r] of s.tables[t]) if (s.norm(r.trip_id) === k) s.tables[t].delete(kk);
            return { error: null }; } }; },
        };
      },
      storage: { from() { return {
        async upload(path, body, opts) { s.calls.push(['upload', path]); const f = maybeFail('upload'); if (f) return f;
          if (!path.startsWith(s.userId + '/')) return { error: { message: 'RLS: wrong folder' } };
          if (!/^(image|video)\//.test(opts.contentType)) return { error: { message: 'mime not allowed' } };
          s.objects.set(path, opts.contentType); return { error: null }; },
        async remove(paths) { s.calls.push(['remove', paths.length]); for (const p of paths) s.objects.delete(p); return { error: null }; },
      }; } },
    };
  }
  counts() { return Object.fromEntries(Object.entries(this.tables).filter(([k]) => k !== 'plan_stops' && k !== 'poi_types').map(([k, v]) => [k, v.size])); }
}

function fresh() { const db = new FakeDb(); return db; }
let passed = 0;
const test = async (name, fn) => { try { await fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.message); process.exitCode = 1; } };
const addPoints = async (db, tripId, session, n, startTs = 1000) => { for (let i = 0; i < n; i++) await db.runAsync('INSERT INTO track_points (trip_id, session, lat, lng, ts) VALUES (?,?,?,?,?)', tripId, session, 13 + i / 1000, 100, startTs + i * 1000); };
const addMedia = async (db, tripId, path, kind = 'photo', size = 1000) => { files.set('DOC/' + path, { size }); return repo.createMedia(db, { tripId, kind, path, lat: 13.7, lng: 100.5, takenAt: Date.now(), durationMs: null }); };
const USER = 'aaaaaaaa-0000-0000-0000-000000000001';

await test('v1 -> v2 migration keeps data and assigns uuids', async () => {
  const db = fresh(); db.db.exec(MIGRATION_V1_SQL);
  db.db.exec("INSERT INTO trips(name,created_at,updated_at) VALUES ('Old',1,1); INSERT INTO pois(trip_id,title,lat,lng,created_at) VALUES (1,'P',1,1,1);");
  db.db.exec(MIGRATION_V2_SQL); db.db.exec(MIGRATION_V3_SQL); db.db.exec(MIGRATION_V4_SQL); db.db.exec(MIGRATION_V5_SQL); db.db.exec(MIGRATION_V6_SQL); db.db.exec(MIGRATION_V7_SQL); db.db.exec(MIGRATION_V8_SQL);
  const t = await db.getFirstAsync('SELECT * FROM trips'); assert.equal(t.uuid.length, 32); assert.equal(t.dirty, 1);
  assert.equal((await db.getFirstAsync('SELECT * FROM pois')).uuid.length, 32);
});

const setup = async () => { const db = fresh(); db.db.exec(MIGRATION_V1_SQL); db.db.exec(MIGRATION_V2_SQL); db.db.exec(MIGRATION_V3_SQL); db.db.exec(MIGRATION_V4_SQL); db.db.exec(MIGRATION_V5_SQL); db.db.exec(MIGRATION_V6_SQL); db.db.exec(MIGRATION_V7_SQL); db.db.exec(MIGRATION_V8_SQL); return db; };

await test('first sync uploads trips, places, points, files, media rows', async () => {
  const db = await setup(); const srv = new FakeServer(USER);
  const tripId = await repo.createTrip(db, 'Chiang Mai', 'note');
  await repo.createPoi(db, { tripId, title: 'Cafe', note: '', lat: 18.8, lng: 98.9 });
  await addPoints(db, tripId, 1, 1200); // > 2 batches of 500
  await addMedia(db, tripId, `media/${tripId}/a.jpg`); await addMedia(db, tripId, `media/${tripId}/b.mp4`, 'video');
  const s = await engine.runSync(db, srv.client(), USER);
  assert.deepEqual(s.errors, []);
  assert.deepEqual(srv.counts(), { trips: 1, pois: 1, media: 2, track_points: 1200 });
  assert.equal(srv.objects.size, 2);
  const [obj] = [...srv.objects.keys()]; assert.ok(obj.startsWith(USER + '/'));
  assert.deepEqual({ ...(await engine.getPendingCounts(db)) }, { records: 0, points: 0, files: 0, deletes: 0 });
  for (const m of srv.tables.media.values()) assert.ok(m.storage_path);
});

await test('second sync is a no-op', async () => {
  const db = await setup(); const srv = new FakeServer(USER);
  const tripId = await repo.createTrip(db, 'T', ''); await repo.createPoi(db, { tripId, title: 'P', note: '', lat: 1, lng: 1 }); await addPoints(db, tripId, 1, 10);
  await engine.runSync(db, srv.client(), USER); srv.calls.length = 0;
  const s = await engine.runSync(db, srv.client(), USER);
  assert.equal(srv.calls.length, 0, JSON.stringify(srv.calls)); assert.deepEqual([s.trips, s.pois, s.points, s.files, s.mediaRows], [0, 0, 0, 0, 0]);
});

await test('edits are pushed: place update and caption', async () => {
  const db = await setup(); const srv = new FakeServer(USER);
  const tripId = await repo.createTrip(db, 'T', ''); const poiId = await repo.createPoi(db, { tripId, title: 'Old', note: '', lat: 1, lng: 1 });
  const mediaId = await addMedia(db, tripId, `media/${tripId}/a.jpg`);
  await engine.runSync(db, srv.client(), USER);
  await repo.updatePoi(db, poiId, { title: 'New title', note: 'n', lat: 2, lng: 2 }); await repo.updateMediaCaption(db, mediaId, 'sunset');
  const s = await engine.runSync(db, srv.client(), USER);
  assert.equal([...srv.tables.pois.values()][0].title, 'New title'); assert.equal([...srv.tables.media.values()][0].caption, 'sunset');
  assert.deepEqual([s.pois, s.mediaRows, s.files], [1, 1, 0]);
});

await test('deleting place, media and trip is applied on the server (incl. stored files)', async () => {
  const db = await setup(); const srv = new FakeServer(USER);
  const tripId = await repo.createTrip(db, 'T', ''); const poiId = await repo.createPoi(db, { tripId, title: 'P', note: '', lat: 1, lng: 1 });
  const m1 = await addMedia(db, tripId, `media/${tripId}/a.jpg`); await addMedia(db, tripId, `media/${tripId}/b.jpg`); await addPoints(db, tripId, 1, 5);
  await engine.runSync(db, srv.client(), USER); assert.equal(srv.objects.size, 2);
  await repo.deletePoi(db, poiId); await repo.deleteMedia(db, m1);
  await engine.runSync(db, srv.client(), USER);
  assert.equal(srv.tables.pois.size, 0); assert.equal(srv.tables.media.size, 1); assert.equal(srv.objects.size, 1);
  await repo.deleteTrip(db, tripId);
  const s = await engine.runSync(db, srv.client(), USER);
  assert.deepEqual(srv.counts(), { trips: 0, pois: 0, media: 0, track_points: 0 }); assert.equal(srv.objects.size, 0);
  assert.equal((await engine.getPendingCounts(db)).deletes, 0); assert.ok(s.deletesApplied >= 2);
});

await test('deleting something that never reached the server queues nothing', async () => {
  const db = await setup(); const tripId = await repo.createTrip(db, 'T', ''); await repo.deleteTrip(db, tripId);
  assert.equal((await engine.getPendingCounts(db)).deletes, 0);
});

await test('network failure mid-sync keeps progress and resumes without duplicates', async () => {
  const db = await setup(); const srv = new FakeServer(USER);
  const tripId = await repo.createTrip(db, 'T', ''); await repo.createPoi(db, { tripId, title: 'P', note: '', lat: 1, lng: 1 }); await addPoints(db, tripId, 1, 1200);
  let pointBatches = 0; srv.failOn = (w) => w === 'upsert:track_points' && ++pointBatches === 2;
  const s1 = await engine.runSync(db, srv.client(), USER);
  assert.equal(s1.errors.length, 1); assert.match(s1.errors[0], /points/);
  assert.equal(srv.tables.trips.size, 1); assert.equal(srv.tables.track_points.size, 500);
  const pend = await engine.getPendingCounts(db); assert.equal(pend.points, 700); assert.equal(pend.records, 0);
  srv.failOn = null; const s2 = await engine.runSync(db, srv.client(), USER);
  assert.deepEqual(s2.errors, []); assert.equal(srv.tables.track_points.size, 1200);
});

await test('failure on trips push leaves rows dirty (not lost)', async () => {
  const db = await setup(); const srv = new FakeServer(USER); await repo.createTrip(db, 'T', '');
  srv.failOn = (w) => w === 'upsert:trips'; const s = await engine.runSync(db, srv.client(), USER);
  assert.equal(s.errors.length, 1); assert.equal((await db.getFirstAsync('SELECT dirty, on_server FROM trips')).dirty, 1);
  srv.failOn = null; await engine.runSync(db, srv.client(), USER); assert.equal(srv.tables.trips.size, 1);
});

await test('rows left "in flight" by a crashed sync are recovered', async () => {
  const db = await setup(); const srv = new FakeServer(USER); await repo.createTrip(db, 'T', '');
  db.db.exec('UPDATE trips SET dirty = 2'); await engine.runSync(db, srv.client(), USER); assert.equal(srv.tables.trips.size, 1);
});

await test('duplicate (session, ts) points do not break the batch', async () => {
  const db = await setup(); const srv = new FakeServer(USER); const tripId = await repo.createTrip(db, 'T', '');
  await addPoints(db, tripId, 1, 3); await db.runAsync('INSERT INTO track_points (trip_id, session, lat, lng, ts) VALUES (?,?,?,?,?)', tripId, 1, 50, 50, 1000);
  const s = await engine.runSync(db, srv.client(), USER); assert.deepEqual(s.errors, []); assert.equal(srv.tables.track_points.size, 3);
  assert.equal((await engine.getPendingCounts(db)).points, 0);
});

await test('points recorded while sync runs are not lost', async () => {
  const db = await setup(); const srv = new FakeServer(USER); const tripId = await repo.createTrip(db, 'T', ''); await addPoints(db, tripId, 1, 10);
  const client = srv.client(); const orig = client.from; let injected = false;
  client.from = (t) => { if (t === 'track_points' && !injected) { injected = true; db.db.exec(`INSERT INTO track_points (trip_id, session, lat, lng, ts) VALUES (${tripId},1,9,9,999999)`); } return orig.call(client, t); };
  await engine.runSync(db, client, USER);
  // The point inserted mid-sync is picked up by the same run (the loop re-queries unsynced rows).
  assert.equal((await engine.getPendingCounts(db)).points, 0); assert.equal(srv.tables.track_points.size, 11);
});

await test('edit made during sync stays dirty', async () => {
  const db = await setup(); const srv = new FakeServer(USER); const tripId = await repo.createTrip(db, 'T', '');
  const poiId = await repo.createPoi(db, { tripId, title: 'v1', note: '', lat: 1, lng: 1 });
  const client = srv.client(); const orig = client.from; let edited = false;
  client.from = (t) => { if (t === 'pois' && !edited) { edited = true; repo.updatePoi(db, poiId, { title: 'v2', note: '', lat: 1, lng: 1 }); } return orig.call(client, t); };
  await engine.runSync(db, client, USER);
  assert.equal((await db.getFirstAsync('SELECT dirty FROM pois')).dirty, 1);
  await engine.runSync(db, srv.client(), USER); assert.equal([...srv.tables.pois.values()][0].title, 'v2');
});

await test('files over 50 MB are skipped but their pins still sync', async () => {
  const db = await setup(); const srv = new FakeServer(USER); const tripId = await repo.createTrip(db, 'T', '');
  await addMedia(db, tripId, `media/${tripId}/big.mp4`, 'video', 60 * 1024 * 1024);
  const s = await engine.runSync(db, srv.client(), USER);
  assert.equal(s.skippedLarge, 1); assert.equal(srv.objects.size, 0); assert.equal(srv.tables.media.size, 1); assert.equal([...srv.tables.media.values()][0].storage_path, null);
});

await test('missing local file does not block other uploads', async () => {
  const db = await setup(); const srv = new FakeServer(USER); const tripId = await repo.createTrip(db, 'T', '');
  await addMedia(db, tripId, `media/${tripId}/gone.jpg`); files.delete(`DOC/media/${tripId}/gone.jpg`); await addMedia(db, tripId, `media/${tripId}/ok.jpg`);
  const s = await engine.runSync(db, srv.client(), USER); assert.deepEqual(s.errors, []); assert.equal(srv.objects.size, 1);
});

await test('signing in with a different account re-uploads everything to it', async () => {
  const db = await setup(); const a = new FakeServer(USER); const B = 'bbbbbbbb-0000-0000-0000-000000000002'; const b = new FakeServer(B);
  const tripId = await repo.createTrip(db, 'T', ''); await addPoints(db, tripId, 1, 5); await addMedia(db, tripId, `media/${tripId}/a.jpg`);
  await engine.runSync(db, a.client(), USER); const p = await repo.createPoi(db, { tripId, title: 'x', note: '', lat: 1, lng: 1 }); await repo.deletePoi(db, p);
  await engine.runSync(db, b.client(), B);
  assert.deepEqual(b.counts(), { trips: 1, pois: 0, media: 1, track_points: 5 }); assert.ok([...b.objects.keys()][0].startsWith(B + '/'));
});

await test('uuid format is accepted by Postgres (32 hex)', async () => {
  const db = await setup(); const id = await repo.createTrip(db, 'T', ''); const t = await db.getFirstAsync('SELECT uuid FROM trips WHERE id = ?', id);
  assert.match(t.uuid, /^[0-9a-f]{32}$/);
});

console.log(`\n${passed} passed`);
