import { parseOffsets } from '@/lib/reminders';
import type { SupabaseClient } from '@supabase/supabase-js';
import { File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { Media, PlanStop, Poi, PoiType, TrackPoint, Trip } from '@/db/types';
import { deleteMediaFile, deleteTripMediaFolder } from '@/lib/media-files';
import { MAX_UPLOAD_BYTES, STORAGE_BUCKET } from '@/lib/supabase';

export type SyncSummary = {
  deletesApplied: number;
  trips: number;
  pois: number;
  points: number;
  files: number;
  mediaRows: number;
  /** Plan stops uploaded (and ticks sent). */
  plan: number;
  /** Custom place types uploaded. */
  types: number;
  /** Files left on the device because they exceed the upload size limit. */
  skippedLarge: number;
  /** Trips that belonged to another account on the server and were uploaded as new copies. */
  reidentified: number;
  errors: string[];
};

export type PendingCounts = {
  records: number;
  points: number;
  files: number;
  deletes: number;
};

const iso = (ms: number) => new Date(ms).toISOString();
const POINT_BATCH = 500;
const ROW_BATCH = 200;

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.3gp': 'video/3gpp',
  '.webm': 'video/webm',
};

function contentTypeFor(path: string, kind: 'photo' | 'video'): string {
  const ext = path.slice(path.lastIndexOf('.')).toLowerCase();
  return MIME_BY_EXT[ext] ?? (kind === 'photo' ? 'image/jpeg' : 'video/mp4');
}

function errorMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return String(e);
}

function isNetworkError(e: unknown): boolean {
  return /network request failed|failed to fetch|network error|timed out/i.test(errorMessage(e));
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const placeholders = (n: number) => Array(n).fill('?').join(',');

/** Trips whose server copy I can write to. */
const SYNCABLE_TRIPS = 'SELECT id FROM trips WHERE on_server = 1 AND access_lost = 0';

/**
 * Backups are tied to one account. If the signed-in account differs from the one this device last
 * synced with, my own data is re-identified (fresh uuids) and marked as not yet uploaded, so it goes
 * to the new account as a new copy. Fresh uuids matter: the old account's rows still exist on the
 * server under the old uuids and would reject writes from another user. Data pulled from other
 * members belongs to the previous account's view and is dropped (it is pulled again if the new
 * account is a member too).
 */
export async function ensureSyncOwner(db: SQLiteDatabase, userId: string) {
  const row = await db.getFirstAsync<{ value: string | null }>("SELECT value FROM kv WHERE key = 'sync.userId'");
  const previous = row?.value ?? null;
  if (previous === userId) return;

  if (previous !== null) {
    const foreignMedia = await db.getAllAsync<{ path: string }>('SELECT path FROM media WHERE author_id IS NOT NULL');
    const foreignTrips = await db.getAllAsync<{ id: number }>('SELECT id FROM trips WHERE owner_id IS NOT NULL');
    foreignMedia.forEach((m) => deleteMediaFile(m.path));
    foreignTrips.forEach((t) => deleteTripMediaFolder(t.id));
  }
  await db.withTransactionAsync(async () => {
    if (previous !== null) {
      await db.execAsync(`
        DELETE FROM trips WHERE owner_id IS NOT NULL;
        DELETE FROM pois WHERE author_id IS NOT NULL;
        DELETE FROM media WHERE author_id IS NOT NULL;
        DELETE FROM track_points WHERE author_id IS NOT NULL;
        DELETE FROM trip_members_local;
        UPDATE trips SET uuid = lower(hex(randomblob(16))), dirty = 1, on_server = 0, access_lost = 0, pulled_at = NULL;
        UPDATE pois SET uuid = lower(hex(randomblob(16))), dirty = 1, on_server = 0;
        UPDATE media SET uuid = lower(hex(randomblob(16))), dirty = 1, on_server = 0, remote_path = NULL;
        UPDATE plan_stops SET uuid = lower(hex(randomblob(16))), dirty = 1, on_server = 0, done_dirty = 0;
        DELETE FROM poi_types WHERE owner_id IS NOT NULL;
        UPDATE track_points SET synced = 0;
        DELETE FROM pending_deletes;
      `);
    }
    if (previous !== null) {
      // My custom types get new ids too (the old ones belong to the previous account on the server); my places follow.
      for (const type of await db.getAllAsync<{ id: number; uuid: string }>('SELECT id, uuid FROM poi_types')) {
        const fresh = await db.getFirstAsync<{ u: string }>('SELECT lower(hex(randomblob(16))) AS u');
        await db.runAsync('UPDATE poi_types SET uuid = ?, dirty = 1, on_server = 0 WHERE id = ?', fresh!.u, type.id);
        await db.runAsync('UPDATE pois SET type = ? WHERE type = ?', fresh!.u, type.uuid);
      }
    }
    await db.runAsync("INSERT OR REPLACE INTO kv (key, value) VALUES ('sync.userId', ?)", userId);
  });
}

export async function getPendingCounts(db: SQLiteDatabase): Promise<PendingCounts> {
  const row = await db.getFirstAsync<PendingCounts>(`
    SELECT
      (SELECT COUNT(*) FROM trips WHERE dirty > 0 AND owner_id IS NULL) +
      (SELECT COUNT(*) FROM pois WHERE dirty > 0 AND author_id IS NULL) +
      (SELECT COUNT(*) FROM media WHERE dirty > 0 AND author_id IS NULL) +
      (SELECT COUNT(*) FROM plan_stops WHERE (dirty > 0 AND trip_id IN (SELECT id FROM trips WHERE owner_id IS NULL)) OR done_dirty = 1) +
      (SELECT COUNT(*) FROM poi_types WHERE dirty > 0 AND owner_id IS NULL) AS records,
      (SELECT COUNT(*) FROM track_points WHERE synced = 0 AND author_id IS NULL) AS points,
      (SELECT COUNT(*) FROM media WHERE remote_path IS NULL AND author_id IS NULL) AS files,
      (SELECT COUNT(*) FROM pending_deletes) AS deletes
  `);
  return row ?? { records: 0, points: 0, files: 0, deletes: 0 };
}

export async function runSync(
  db: SQLiteDatabase,
  client: SupabaseClient,
  userId: string,
  onStep?: (step: 'deletes' | 'trips' | 'types' | 'places' | 'plan' | 'points' | 'files' | 'media') => void
): Promise<SyncSummary> {
  const summary: SyncSummary = {
    deletesApplied: 0,
    trips: 0,
    pois: 0,
    points: 0,
    files: 0,
    mediaRows: 0,
    plan: 0,
    types: 0,
    skippedLarge: 0,
    reidentified: 0,
    errors: [],
  };

  await ensureSyncOwner(db, userId);
  // A previous run may have been interrupted while rows were marked "in flight" (dirty = 2).
  await db.execAsync('UPDATE trips SET dirty = 1 WHERE dirty = 2; UPDATE pois SET dirty = 1 WHERE dirty = 2; UPDATE media SET dirty = 1 WHERE dirty = 2; UPDATE plan_stops SET dirty = 1 WHERE dirty = 2; UPDATE poi_types SET dirty = 1 WHERE dirty = 2;');

  const steps: [Parameters<NonNullable<typeof onStep>>[0], () => Promise<void>][] = [
    ['deletes', () => applyDeletes(db, client, summary)],
    ['trips', () => pushTrips(db, client, summary)],
    ['types', () => pushPoiTypes(db, client, summary)],
    ['places', () => pushPois(db, client, summary)],
    ['plan', () => pushPlanStops(db, client, summary)],
    ['plan', () => pushPlanDone(db, client, summary)],
    ['points', () => pushPoints(db, client, userId, summary)],
    ['files', () => uploadFiles(db, client, userId, summary)],
    ['media', () => pushMedia(db, client, summary)],
  ];

  for (const [name, run] of steps) {
    onStep?.(name);
    try {
      await run();
    } catch (e) {
      summary.errors.push(`${name}: ${errorMessage(e)}`);
      // No point trying the remaining steps while offline.
      if (isNetworkError(e)) break;
    }
  }
  return summary;
}

// ─── deletes ───────────────────────────────────────────────────────────────
async function applyDeletes(db: SQLiteDatabase, client: SupabaseClient, summary: SyncSummary) {
  const rows = await db.getAllAsync<{ id: number; kind: 'trip' | 'poi' | 'media' | 'leave' | 'plan' | 'poitype'; uuid: string; remote_path: string | null }>(
    'SELECT id, kind, uuid, remote_path FROM pending_deletes ORDER BY id'
  );
  for (const row of rows) {
    if (row.kind === 'media' && row.remote_path) {
      const { error } = await client.storage.from(STORAGE_BUCKET).remove([row.remote_path]);
      if (error) throw error;
    }
    if (row.kind === 'leave') {
      const { error } = await client.rpc('leave_trip', { p_trip: row.uuid });
      // Already gone from the trip is fine (leave_trip deletes nothing). An owner cannot leave; drop the entry.
      if (error && !/owner_cannot_leave/.test(error.message)) throw error;
    } else {
      const table = row.kind === 'trip' ? 'trips' : row.kind === 'poi' ? 'pois' : row.kind === 'plan' ? 'plan_stops' : row.kind === 'poitype' ? 'poi_types' : 'media';
      const { error } = await client.from(table).delete().eq('id', row.uuid);
      if (error) throw error;
    }
    await db.runAsync('DELETE FROM pending_deletes WHERE id = ?', row.id);
    summary.deletesApplied++;
  }
}

// ─── records ───────────────────────────────────────────────────────────────
/** Marks changed rows as in flight (2) so edits made while syncing stay dirty (1). */
async function claim(db: SQLiteDatabase, table: 'trips' | 'pois' | 'media' | 'plan_stops' | 'poi_types', where = '1 = 1') {
  await db.runAsync(`UPDATE ${table} SET dirty = 2 WHERE dirty = 1 AND ${where}`);
}

async function finish(db: SQLiteDatabase, table: 'trips' | 'pois' | 'media' | 'plan_stops' | 'poi_types', ids: number[]) {
  for (const batch of chunk(ids, 400)) {
    await db.runAsync(`UPDATE ${table} SET dirty = 0, on_server = 1 WHERE dirty = 2 AND id IN (${placeholders(batch.length)})`, batch);
  }
}

async function release(db: SQLiteDatabase, table: 'trips' | 'pois' | 'media' | 'plan_stops' | 'poi_types') {
  await db.runAsync(`UPDATE ${table} SET dirty = 1 WHERE dirty = 2`);
}

const isRlsViolation = (e: { message?: string; code?: string }) => e.code === '42501' || /row-level security/i.test(e.message ?? '');

const tripRow = (t: Pick<Trip, 'uuid' | 'name' | 'note' | 'created_at' | 'depart_at' | 'remind_offsets'>) => ({
  id: t.uuid,
  name: t.name,
  note: t.note,
  depart_at: t.depart_at ? iso(t.depart_at) : null,
  remind_offsets: t.depart_at ? parseOffsets(t.remind_offsets) : [],
  created_at: iso(t.created_at),
  updated_at: new Date().toISOString(),
});

/**
 * Gives a trip of mine (and everything I added to it) new ids and marks it as not yet uploaded.
 * Used when the server already holds a trip with the same id that belongs to someone else, which
 * happens when this phone's data was first uploaded under another account.
 * Returns the trip's new uuid; the trip row is left "in flight" (dirty = 2) for the caller to finish.
 */
async function reidentifyTrip(db: SQLiteDatabase, tripId: number): Promise<string> {
  const foreign = await db.getAllAsync<{ path: string }>('SELECT path FROM media WHERE trip_id = ? AND author_id IS NOT NULL', tripId);
  foreign.forEach((m) => deleteMediaFile(m.path));
  const fresh = await db.getFirstAsync<{ u: string }>('SELECT lower(hex(randomblob(16))) AS u');
  const uuid = fresh!.u;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE trips SET uuid = ?, on_server = 0, dirty = 2, pulled_at = NULL WHERE id = ?', uuid, tripId);
    await db.runAsync('UPDATE pois SET uuid = lower(hex(randomblob(16))), on_server = 0, dirty = 1 WHERE trip_id = ? AND author_id IS NULL', tripId);
    await db.runAsync(
      'UPDATE media SET uuid = lower(hex(randomblob(16))), on_server = 0, dirty = 1, remote_path = NULL WHERE trip_id = ? AND author_id IS NULL',
      tripId
    );
    await db.runAsync('UPDATE track_points SET synced = 0 WHERE trip_id = ? AND author_id IS NULL', tripId);
    await db.runAsync('UPDATE plan_stops SET uuid = lower(hex(randomblob(16))), on_server = 0, dirty = 1, done_dirty = 0 WHERE trip_id = ?', tripId);
    // What other people added, and the member list, belong to the other account's trip.
    await db.runAsync('DELETE FROM pois WHERE trip_id = ? AND author_id IS NOT NULL', tripId);
    await db.runAsync('DELETE FROM media WHERE trip_id = ? AND author_id IS NOT NULL', tripId);
    await db.runAsync('DELETE FROM track_points WHERE trip_id = ? AND author_id IS NOT NULL', tripId);
    await db.runAsync('DELETE FROM trip_members_local WHERE trip_id = ?', tripId);
  });
  return uuid;
}

async function pushTrips(db: SQLiteDatabase, client: SupabaseClient, summary: SyncSummary) {
  await claim(db, 'trips', 'owner_id IS NULL');
  const rows = await db.getAllAsync<Trip>('SELECT * FROM trips WHERE dirty = 2');
  try {
    for (const batch of chunk(rows, ROW_BATCH)) {
      const { error } = await client.from('trips').upsert(batch.map(tripRow));
      if (!error) {
        await finish(db, 'trips', batch.map((t) => t.id));
        summary.trips += batch.length;
        continue;
      }
      if (!isRlsViolation(error)) throw error;

      // At least one trip clashes with a trip that belongs to someone else. Go one by one.
      for (const trip of batch) {
        const single = await client.from('trips').upsert([tripRow(trip)]);
        if (!single.error) {
          await finish(db, 'trips', [trip.id]);
          summary.trips++;
          continue;
        }
        if (!isRlsViolation(single.error)) throw single.error;
        // If I can see that trip it is not a stranger's, so this is a real permission problem: report it.
        const visible = await client.from('trips').select('id').eq('id', trip.uuid);
        if (visible.error) throw visible.error;
        if ((visible.data?.length ?? 0) > 0) throw single.error;
        const uuid = await reidentifyTrip(db, trip.id);
        const retry = await client.from('trips').upsert([tripRow({ ...trip, uuid })]);
        if (retry.error) throw retry.error;
        await finish(db, 'trips', [trip.id]);
        summary.trips++;
        summary.reidentified++;
      }
    }
  } finally {
    await release(db, 'trips');
  }
}

async function pushPois(db: SQLiteDatabase, client: SupabaseClient, summary: SyncSummary) {
  await claim(db, 'pois', `author_id IS NULL AND trip_id IN (${SYNCABLE_TRIPS})`);
  const rows = await db.getAllAsync<Poi & { trip_uuid: string }>(
    'SELECT p.*, t.uuid AS trip_uuid FROM pois p JOIN trips t ON t.id = p.trip_id WHERE p.dirty = 2'
  );
  try {
    for (const batch of chunk(rows, ROW_BATCH)) {
      const { error } = await client.from('pois').upsert(
        batch.map((p) => ({
          id: p.uuid,
          trip_id: p.trip_uuid,
          title: p.title,
          note: p.note,
          lat: p.lat,
          lng: p.lng,
          type: p.type,
          created_at: iso(p.created_at),
          updated_at: new Date().toISOString(),
        }))
      );
      if (error) throw error;
      await finish(db, 'pois', batch.map((p) => p.id));
      summary.pois += batch.length;
    }
  } finally {
    await release(db, 'pois');
  }
}

// ─── place types ───────────────────────────────────────────────────────────
async function pushPoiTypes(db: SQLiteDatabase, client: SupabaseClient, summary: SyncSummary) {
  await claim(db, 'poi_types', 'owner_id IS NULL');
  const rows = await db.getAllAsync<PoiType>('SELECT * FROM poi_types WHERE dirty = 2');
  try {
    for (const batch of chunk(rows, ROW_BATCH)) {
      const { error } = await client.from('poi_types').upsert(
        batch.map((t) => ({
          id: t.uuid,
          name: t.name,
          name_th: t.name_th,
          name_en: t.name_en,
          emoji: t.emoji,
          color: t.color,
          position: t.position,
          created_at: iso(t.created_at),
          updated_at: new Date().toISOString(),
        }))
      );
      if (error) throw error;
      await finish(db, 'poi_types', batch.map((t) => t.id));
      summary.types += batch.length;
    }
  } finally {
    await release(db, 'poi_types');
  }
}

// ─── trip plan ─────────────────────────────────────────────────────────────
/** Plan stops of trips I own (the owner is the only one who writes the plan). */
const OWN_SYNCABLE_TRIPS = 'SELECT id FROM trips WHERE on_server = 1 AND access_lost = 0 AND owner_id IS NULL';

async function pushPlanStops(db: SQLiteDatabase, client: SupabaseClient, summary: SyncSummary) {
  await claim(db, 'plan_stops', `trip_id IN (${OWN_SYNCABLE_TRIPS})`);
  const rows = await db.getAllAsync<PlanStop & { trip_uuid: string }>(
    'SELECT s.*, t.uuid AS trip_uuid FROM plan_stops s JOIN trips t ON t.id = s.trip_id WHERE s.dirty = 2'
  );
  try {
    for (const batch of chunk(rows, ROW_BATCH)) {
      // done_at / done_by are left out on purpose: ticks go through set_plan_stop_done, so this upsert never undoes a tick.
      const { error } = await client.from('plan_stops').upsert(
        batch.map((p) => ({
          id: p.uuid,
          trip_id: p.trip_uuid,
          kind: p.kind,
          title: p.title,
          note: p.note,
          lat: p.lat,
          lng: p.lng,
          position: p.position,
          planned_at: p.planned_at === null ? null : iso(p.planned_at),
          created_at: iso(p.created_at),
          updated_at: new Date().toISOString(),
        }))
      );
      if (error) throw error;
      await finish(db, 'plan_stops', batch.map((p) => p.id));
      summary.plan += batch.length;
    }
  } finally {
    await release(db, 'plan_stops');
  }
}

/** Sends ticks (anyone in the trip can tick a stop). A stop that is gone or a trip I left drops the tick. */
async function pushPlanDone(db: SQLiteDatabase, client: SupabaseClient, summary: SyncSummary) {
  const rows = await db.getAllAsync<PlanStop>(
    `SELECT s.* FROM plan_stops s JOIN trips t ON t.id = s.trip_id
     WHERE s.done_dirty = 1 AND s.on_server = 1 AND t.on_server = 1 AND t.access_lost = 0`
  );
  for (const s of rows) {
    const done = s.done_at !== null;
    const { error } = await client.rpc('set_plan_stop_done', { p_stop: s.uuid, p_done: done });
    if (error && !/forbidden/.test(error.message ?? '')) throw error;
    // Clear the flag only if the tick was not changed again while this call was running.
    await db.runAsync(`UPDATE plan_stops SET done_dirty = 0 WHERE id = ? AND (done_at IS NOT NULL) = ?`, s.id, done ? 1 : 0);
    if (!error) summary.plan++;
  }
}

// ─── track points ──────────────────────────────────────────────────────────
async function pushPoints(db: SQLiteDatabase, client: SupabaseClient, userId: string, summary: SyncSummary) {
  const trips = await db.getAllAsync<{ id: number; uuid: string }>(`SELECT id, uuid FROM trips WHERE id IN (${SYNCABLE_TRIPS})`);
  for (const trip of trips) {
    for (;;) {
      const points = await db.getAllAsync<TrackPoint>(
        'SELECT * FROM track_points WHERE trip_id = ? AND synced = 0 AND author_id IS NULL ORDER BY id LIMIT ?',
        trip.id,
        POINT_BATCH
      );
      if (points.length === 0) break;

      // The server key is (trip, session, time); a batch must not contain the same key twice.
      const unique = new Map<string, TrackPoint>();
      for (const p of points) unique.set(`${p.session}:${p.ts}`, p);

      const { error } = await client.from('track_points').upsert(
        [...unique.values()].map((p) => ({
          trip_id: trip.uuid,
          user_id: userId,
          session: p.session,
          ts: iso(p.ts),
          lat: p.lat,
          lng: p.lng,
          alt: p.alt,
          accuracy: p.accuracy,
          speed: p.speed,
        })),
        { onConflict: 'trip_id,user_id,session,ts' }
      );
      if (error) throw error;
      await db.runAsync(`UPDATE track_points SET synced = 1 WHERE id IN (${placeholders(points.length)})`, points.map((p) => p.id));
      summary.points += points.length;
    }
  }
}

// ─── media ─────────────────────────────────────────────────────────────────
async function uploadFiles(db: SQLiteDatabase, client: SupabaseClient, userId: string, summary: SyncSummary) {
  const rows = await db.getAllAsync<Media & { trip_uuid: string }>(
    `SELECT m.*, t.uuid AS trip_uuid FROM media m JOIN trips t ON t.id = m.trip_id
     WHERE m.remote_path IS NULL AND m.author_id IS NULL AND t.on_server = 1 AND t.access_lost = 0`
  );
  for (const m of rows) {
    const file = new File(Paths.document, m.path);
    if (!file.exists) continue;
    if ((file.size ?? 0) > MAX_UPLOAD_BYTES) {
      summary.skippedLarge++;
      continue;
    }
    const ext = m.path.slice(m.path.lastIndexOf('.'));
    const remotePath = `${userId}/${m.trip_uuid}/${m.uuid}${ext}`;
    const bytes = await file.bytes();
    const { error } = await client.storage.from(STORAGE_BUCKET).upload(remotePath, bytes, {
      contentType: contentTypeFor(m.path, m.kind),
      upsert: true,
    });
    if (error) throw error;
    await db.runAsync('UPDATE media SET remote_path = ?, dirty = 1 WHERE id = ?', remotePath, m.id);
    summary.files++;
  }
}

async function pushMedia(db: SQLiteDatabase, client: SupabaseClient, summary: SyncSummary) {
  await claim(db, 'media', `author_id IS NULL AND trip_id IN (${SYNCABLE_TRIPS})`);
  const rows = await db.getAllAsync<Media & { trip_uuid: string }>(
    'SELECT m.*, t.uuid AS trip_uuid FROM media m JOIN trips t ON t.id = m.trip_id WHERE m.dirty = 2'
  );
  try {
    for (const batch of chunk(rows, ROW_BATCH)) {
      const { error } = await client.from('media').upsert(
        batch.map((m) => {
          const file = new File(Paths.document, m.path);
          return {
            id: m.uuid,
            trip_id: m.trip_uuid,
            kind: m.kind,
            storage_path: m.remote_path,
            lat: m.lat,
            lng: m.lng,
            taken_at: iso(m.taken_at),
            caption: m.caption,
            duration_ms: m.duration_ms === null ? null : Math.round(m.duration_ms),
            size_bytes: file.exists ? file.size : null,
            updated_at: new Date().toISOString(),
          };
        })
      );
      if (error) throw error;
      await finish(db, 'media', batch.map((m) => m.id));
      summary.mediaRows += batch.length;
    }
  } finally {
    await release(db, 'media');
  }
}
