import './hooks.mjs';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { files, File } from './stubs.mjs';

const R = (p) => import(new URL('../../src/' + p, import.meta.url).href);
const { MIGRATION_V1_SQL, MIGRATION_V2_SQL, MIGRATION_V3_SQL, MIGRATION_V4_SQL, MIGRATION_V5_SQL, MIGRATION_V6_SQL, MIGRATION_V7_SQL, MIGRATION_V8_SQL } = await R('db/schema.ts');
const repo = await R('db/repo.ts'); const engine = await R('sync/engine.ts'); const restore = await R('sync/restore.ts');

class FakeDb {
  constructor() { this.db = new DatabaseSync(':memory:'); this.db.exec('PRAGMA foreign_keys = ON'); this.db.exec(MIGRATION_V1_SQL); this.db.exec(MIGRATION_V2_SQL); this.db.exec(MIGRATION_V3_SQL); this.db.exec(MIGRATION_V4_SQL); this.db.exec(MIGRATION_V5_SQL); this.db.exec(MIGRATION_V6_SQL); this.db.exec(MIGRATION_V7_SQL); this.db.exec(MIGRATION_V8_SQL); }
  args(p) { return p.length === 1 && Array.isArray(p[0]) ? p[0] : p; }
  async execAsync(sql) { this.db.exec(sql); }
  async runAsync(sql, ...p) { const r = this.db.prepare(sql).run(...this.args(p)); return { lastInsertRowId: Number(r.lastInsertRowid), changes: r.changes }; }
  async getAllAsync(sql, ...p) { return this.db.prepare(sql).all(...this.args(p)).map((r) => ({ ...r })); }
  async getFirstAsync(sql, ...p) { const r = this.db.prepare(sql).get(...this.args(p)); return r ? { ...r } : null; }
  async prepareAsync(sql) { const st = this.db.prepare(sql); return { executeAsync: async (...p) => { st.run(...this.args(p)); }, finalizeAsync: async () => {} }; }
  async withTransactionAsync(fn) { this.db.exec('BEGIN'); try { await fn(); this.db.exec('COMMIT'); } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
}

const dashed = (h) => /^[0-9a-f]{32}$/.test(h) ? `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}` : h;
class FakeServer {
  constructor(userId) { this.userId = userId; this.t = { trips: new Map(), pois: new Map(), media: new Map(), track_points: new Map(), plan_stops: new Map(), poi_types: new Map(), trip_members: new Map(), profiles: new Map() }; this.objects = new Map(); this.failOn = null; this.maxRows = 1000; this.log = []; }
  norm(id) { return String(id).replace(/-/g, '').toLowerCase(); }
  client() {
    const s = this;
    return {
      from(table) {
        const rows = () => [...s.t[table].values()];
        return {
          async upsert(batch) {
            for (const r of batch) { const k = table === 'track_points' ? `${s.norm(r.trip_id)}|${r.session}|${r.ts}` : s.norm(r.id); s.t[table].set(k, { user_id: s.userId, created_at: new Date(0).toISOString(), ...r }); }
            return { error: null };
          },
          delete() { return { async eq(col, val) { const k = s.norm(val); s.t[table].delete(k); return { error: null }; } }; },
          select() {
            const q = { filters: [], orders: [] };
            const chain = {
              eq(col, val) { q.filters.push([col, val]); return chain; },
              in(col, vals) { q.filters.push([col, vals]); return chain; },
              order(col) { q.orders.push(col); return chain; },
              then(res, rej) { return chain.range(0, 999).then(res, rej); },
              range(from, to) {
                s.log.push(['select', table, from, to]);
                if (s.failOn && s.failOn(table, from)) return Promise.resolve({ data: null, error: { message: 'Network request failed' } });
                let out = rows().filter((r) => q.filters.every(([c, v]) => Array.isArray(v) ? v.map(s.norm).includes(s.norm(r[c])) : s.norm(r[c]) === s.norm(v)));
                out.sort((a, b) => { for (const c of q.orders) { if (a[c] < b[c]) return -1; if (a[c] > b[c]) return 1; } return 0; });
                out = out.slice(from, Math.min(to + 1, from + s.maxRows)); // the server never returns more than maxRows
                // Postgres returns dashed uuids
                out = out.map((r) => ({ ...r, ...(r.id ? { id: dashed(s.norm(r.id)) } : {}), ...(r.trip_id ? { trip_id: dashed(s.norm(r.trip_id)) } : {}) }));
                return Promise.resolve({ data: out, error: null });
              },
            };
            return chain;
          },
        };
      },
      storage: { from() { return {
        async upload(path, body, opts) { s.objects.set(path, opts.contentType); return { error: null }; },
        async remove(paths) { for (const p of paths) s.objects.delete(p); return { error: null }; },
        async createSignedUrl(path) { if (!s.objects.has(path)) return { data: null, error: { message: 'Object not found' } }; return { data: { signedUrl: `https://signed.example/${path}?token=x` }, error: null }; },
      }; } },
    };
  }
}

let passed = 0;
const test = async (name, fn) => { try { File.failDownloads = null; await fn(); passed++; console.log('ok  ', name); } catch (e) { console.log('FAIL', name, '\n    ', e.stack.split('\n').slice(0, 3).join('\n     ')); process.exitCode = 1; } };
const U = 'aaaaaaaa-0000-0000-0000-000000000001';
const addPoints = async (db, tripId, session, n, start = 1000) => { for (let i = 0; i < n; i++) await db.runAsync('INSERT INTO track_points (trip_id, session, lat, lng, alt, ts) VALUES (?,?,?,?,?,?)', tripId, session, 13 + i / 10000, 100 + i / 10000, 5, start + i * 1000); };
const addMedia = async (db, tripId, name, kind = 'photo', size = 1000) => { const path = `media/${tripId}/${name}`; files.set('DOC/' + path, { size }); return repo.createMedia(db, { tripId, kind, path, lat: 13.7, lng: 100.5, takenAt: 1700000000000, durationMs: kind === 'video' ? 5000 : null }); };

// Device 1 has trips and backs them up; returns the server.
const backedUp = async () => {
  const srv = new FakeServer(U); const d1 = new FakeDb();
  const t1 = await repo.createTrip(d1, 'Chiang Mai', 'north'); const t2 = await repo.createTrip(d1, 'Phuket', '');
  await repo.createPoi(d1, { tripId: t1, title: 'Cafe', note: 'good', lat: 18.8, lng: 98.9 }); await repo.createPoi(d1, { tripId: t1, title: 'Temple', note: '', lat: 18.7, lng: 98.8 });
  await addPoints(d1, t1, 1, 2500); await addPoints(d1, t1, 2, 40, 9_000_000); await addPoints(d1, t2, 1, 10);
  const m1 = await addMedia(d1, t1, 'a.jpg'); await repo.updateMediaCaption(d1, m1, 'sunrise'); await addMedia(d1, t1, 'b.mp4', 'video'); await addMedia(d1, t2, 'big.mp4', 'video', 60 * 1024 * 1024);
  const s = await engine.runSync(d1, srv.client(), U); assert.deepEqual(s.errors, []);
  return { srv, d1 };
};
files.clear;

await test('reinstall: restore brings back trips, places, 2540 points (paged), media and files', async () => {
  const { srv } = await backedUp(); files.clear(); // phone wiped
  const d2 = new FakeDb();
  const r = await restore.restoreFromCloud(d2, srv.client(), U);
  assert.deepEqual(r.errors, []); assert.equal(r.trips, 2); assert.equal(r.pois, 2); assert.equal(r.points, 2550); assert.equal(r.media, 3); assert.equal(r.files, 2);
  const trips = await d2.getAllAsync('SELECT name, note, dirty, on_server, length(uuid) AS ul FROM trips ORDER BY name');
  assert.deepEqual(trips.map((t) => [t.name, t.note, t.dirty, t.on_server, t.ul]), [['Chiang Mai', 'north', 0, 1, 32], ['Phuket', '', 0, 1, 32]]);
  const cm = await d2.getFirstAsync("SELECT id FROM trips WHERE name='Chiang Mai'");
  assert.equal((await d2.getFirstAsync('SELECT COUNT(*) AS n FROM track_points WHERE trip_id = ? AND session = 1', cm.id)).n, 2500);
  assert.equal((await d2.getFirstAsync('SELECT COUNT(*) AS n FROM track_points WHERE trip_id = ? AND session = 2', cm.id)).n, 40);
  assert.equal((await d2.getFirstAsync('SELECT COUNT(*) AS n FROM track_points WHERE synced = 0')).n, 0);
  const media = await d2.getAllAsync('SELECT * FROM media ORDER BY id');
  assert.equal(media.find((m) => m.caption === 'sunrise').kind, 'photo');
  for (const m of media.filter((x) => x.remote_path)) { assert.match(m.path, new RegExp(`^media/${m.trip_id}/[0-9a-f]{32}\\.(jpg|mp4)$`)); assert.ok(files.has('DOC/' + m.path), 'file downloaded ' + m.path); }
  const big = media.find((m) => !m.remote_path); assert.ok(big); assert.ok(!files.has('DOC/' + big.path));
  assert.equal(media.find((m) => m.kind === 'video' && m.remote_path).duration_ms, 5000);
  assert.deepEqual({ ...(await engine.getPendingCounts(d2)) }, { records: 0, points: 0, files: 1, deletes: 0 }); // only the too-large file is "waiting"
});

await test('restored data does not get re-uploaded by the next sync', async () => {
  const { srv } = await backedUp(); files.clear(); const d2 = new FakeDb();
  await restore.restoreFromCloud(d2, srv.client(), U);
  const before = JSON.stringify([...srv.t.trips.keys(), srv.t.track_points.size, srv.t.media.size, srv.objects.size]);
  const s = await engine.runSync(d2, srv.client(), U);
  assert.deepEqual(s.errors, []); assert.deepEqual([s.trips, s.pois, s.points, s.mediaRows], [0, 0, 0, 0]);
  assert.equal(JSON.stringify([...srv.t.trips.keys(), srv.t.track_points.size, srv.t.media.size, srv.objects.size]), before);
});

await test('restore is idempotent (no duplicates on second run)', async () => {
  const { srv } = await backedUp(); files.clear(); const d2 = new FakeDb();
  await restore.restoreFromCloud(d2, srv.client(), U); const r2 = await restore.restoreFromCloud(d2, srv.client(), U);
  assert.deepEqual([r2.trips, r2.points, r2.files, r2.errors.length], [0, 0, 0, 0]);
  assert.equal((await d2.getFirstAsync('SELECT COUNT(*) AS n FROM trips')).n, 2); assert.equal((await d2.getFirstAsync('SELECT COUNT(*) AS n FROM track_points')).n, 2550);
});

await test('existing local trips are left alone', async () => {
  const { srv, d1 } = await backedUp(); const before = await d1.getFirstAsync('SELECT COUNT(*) AS n FROM track_points');
  await repo.updatePoi(d1, 1, { title: 'Local edit not yet synced', note: '', lat: 1, lng: 1 });
  const r = await restore.restoreFromCloud(d1, srv.client(), U);
  assert.equal(r.trips, 0); assert.equal((await d1.getFirstAsync('SELECT COUNT(*) AS n FROM track_points')).n, before.n);
  assert.equal((await d1.getFirstAsync('SELECT title FROM pois WHERE id = 1')).title, 'Local edit not yet synced');
});

await test('a trip deleted locally (server delete pending) is not restored', async () => {
  const { srv, d1 } = await backedUp(); const t = await d1.getFirstAsync("SELECT id FROM trips WHERE name='Phuket'");
  await repo.deleteTrip(d1, t.id); const r = await restore.restoreFromCloud(d1, srv.client(), U);
  assert.equal(r.trips, 0); assert.equal((await d1.getFirstAsync('SELECT COUNT(*) AS n FROM trips')).n, 1);
  assert.equal((await d1.getFirstAsync('SELECT COUNT(*) AS n FROM trips WHERE name = ?', 'Phuket')).n, 0);
});

await test('network failure while reading a trip leaves no half-restored trip; rerun completes', async () => {
  const { srv } = await backedUp(); files.clear(); const d2 = new FakeDb();
  let hits = 0; srv.failOn = (table, from) => table === 'track_points' && from === 1000 && ++hits === 1;
  const r1 = await restore.restoreFromCloud(d2, srv.client(), U);
  assert.ok(r1.errors.length >= 1);
  const partial = await d2.getAllAsync('SELECT t.name, (SELECT COUNT(*) FROM track_points p WHERE p.trip_id = t.id) AS pts FROM trips t');
  for (const t of partial) assert.ok(t.name === 'Chiang Mai' ? false : t.pts > 0 || t.name === 'Phuket', `unexpected partial trip ${JSON.stringify(t)}`);
  srv.failOn = null; const r2 = await restore.restoreFromCloud(d2, srv.client(), U);
  assert.deepEqual(r2.errors, []); assert.equal((await d2.getFirstAsync('SELECT COUNT(*) AS n FROM trips')).n, 2); assert.equal((await d2.getFirstAsync('SELECT COUNT(*) AS n FROM track_points')).n, 2550);
});

await test('file download failure keeps the trip; rerun downloads the missing files', async () => {
  const { srv } = await backedUp(); files.clear(); const d2 = new FakeDb();
  File.failDownloads = () => true;
  const r1 = await restore.restoreFromCloud(d2, srv.client(), U);
  assert.equal(r1.trips, 2); assert.ok(r1.errors.length >= 1); assert.equal(r1.files, 0);
  File.failDownloads = null; const r2 = await restore.restoreFromCloud(d2, srv.client(), U);
  assert.deepEqual(r2.errors, []); assert.equal(r2.trips, 0); assert.equal(r2.files, 2);
});

await test('restored items can be edited and synced back', async () => {
  const { srv } = await backedUp(); files.clear(); const d2 = new FakeDb(); await restore.restoreFromCloud(d2, srv.client(), U);
  const poi = await d2.getFirstAsync("SELECT id FROM pois WHERE title = 'Cafe'"); await repo.updatePoi(d2, poi.id, { title: 'Cafe (edited)', note: '', lat: 1, lng: 1 });
  const s = await engine.runSync(d2, srv.client(), U); assert.deepEqual(s.errors, []); assert.equal(s.pois, 1);
  assert.ok([...srv.t.pois.values()].some((p) => p.title === 'Cafe (edited)')); assert.equal(srv.t.pois.size, 2);
  await repo.deletePoi(d2, poi.id); await engine.runSync(d2, srv.client(), U); assert.equal(srv.t.pois.size, 1);
});

await test('account with no backups restores nothing without errors', async () => {
  const srvB = new FakeServer('bbbbbbbb-0000-0000-0000-000000000002'); const d = new FakeDb();
  const r = await restore.restoreFromCloud(d, srvB.client(), 'bbbbbbbb-0000-0000-0000-000000000002'); assert.deepEqual([r.trips, r.errors.length], [0, 0]);
});

console.log(`\n${passed} passed`);
