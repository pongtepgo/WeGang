import type { SQLiteDatabase } from 'expo-sqlite';
import { distanceOfSessions, groupBySession } from '@/lib/geo';
import { deleteMediaFile, deleteTripMediaFolder } from '@/lib/media-files';
import type { Media, MediaKind, Poi, TrackPoint, Trip, TripMember, TripSummary } from './types';

// ─── key/value settings ────────────────────────────────────────────────────
export async function getKv(db: SQLiteDatabase, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string | null }>('SELECT value FROM kv WHERE key = ?', key);
  return row?.value ?? null;
}

export async function setKv(db: SQLiteDatabase, key: string, value: string | null) {
  if (value === null) {
    await db.runAsync('DELETE FROM kv WHERE key = ?', key);
  } else {
    await db.runAsync(
      'INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      value
    );
  }
}

// ─── trips ─────────────────────────────────────────────────────────────────
export async function listTrips(db: SQLiteDatabase): Promise<TripSummary[]> {
  const trips = await db.getAllAsync<
    Trip & { poi_count: number; media_count: number; member_count: number; owner_name: string | null }
  >(`
    SELECT t.*,
      (SELECT COUNT(*) FROM pois p WHERE p.trip_id = t.id) AS poi_count,
      (SELECT COUNT(*) FROM media m WHERE m.trip_id = t.id) AS media_count,
      MAX(1, (SELECT COUNT(*) FROM trip_members_local x WHERE x.trip_id = t.id AND x.role <> 'former')) AS member_count,
      (SELECT x.display_name FROM trip_members_local x WHERE x.trip_id = t.id AND x.user_id = t.owner_id) AS owner_name
    FROM trips t
    ORDER BY t.created_at DESC
  `);
  const result: TripSummary[] = [];
  for (const trip of trips) {
    const points = await getTrackPoints(db, trip.id, true);
    result.push({ ...trip, distance_m: distanceOfSessions(groupBySession(points)) });
  }
  return result;
}

export async function getTrip(db: SQLiteDatabase, id: number): Promise<Trip | null> {
  return db.getFirstAsync<Trip>('SELECT * FROM trips WHERE id = ?', id);
}

export async function createTrip(db: SQLiteDatabase, name: string, note: string): Promise<number> {
  const now = Date.now();
  const res = await db.runAsync(
    `INSERT INTO trips (uuid, name, note, created_at, updated_at) VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?)`,
    name,
    note,
    now,
    now
  );
  return res.lastInsertRowId;
}

export async function deleteTrip(db: SQLiteDatabase, id: number) {
  await db.withTransactionAsync(async () => {
    const trip = await db.getFirstAsync<{ uuid: string; on_server: number; owner_id: string | null }>(
      'SELECT uuid, on_server, owner_id FROM trips WHERE id = ?',
      id
    );
    if (trip?.on_server) {
      if (trip.owner_id !== null) {
        // Someone else's trip: deleting it here means leaving it (their content and the trip stay for the others).
        await db.runAsync("INSERT INTO pending_deletes (kind, uuid) VALUES ('leave', ?)", trip.uuid);
      } else {
        // My trip: the server cascades rows, but my stored files need their own delete.
        await db.runAsync(
          `INSERT INTO pending_deletes (kind, uuid, remote_path)
           SELECT 'media', uuid, remote_path FROM media
           WHERE trip_id = ? AND remote_path IS NOT NULL AND author_id IS NULL`,
          id
        );
        await db.runAsync("INSERT INTO pending_deletes (kind, uuid) VALUES ('trip', ?)", trip.uuid);
      }
    }
    await db.runAsync('DELETE FROM track_points WHERE trip_id = ?', id);
    await db.runAsync('DELETE FROM pois WHERE trip_id = ?', id);
    await db.runAsync('DELETE FROM media WHERE trip_id = ?', id);
    await db.runAsync('DELETE FROM trips WHERE id = ?', id);
  });
  deleteTripMediaFolder(id);
}

// ─── track points ──────────────────────────────────────────────────────────
/** All recorded points of a trip (every member's), or only mine. */
export async function getTrackPoints(db: SQLiteDatabase, tripId: number, onlyMine = false): Promise<TrackPoint[]> {
  return db.getAllAsync<TrackPoint>(
    `SELECT * FROM track_points WHERE trip_id = ? ${onlyMine ? 'AND author_id IS NULL' : ''} ORDER BY author_id, session, ts, id`,
    tripId
  );
}

// ─── POIs ──────────────────────────────────────────────────────────────────
export async function listPois(db: SQLiteDatabase, tripId: number): Promise<Poi[]> {
  return db.getAllAsync<Poi>('SELECT * FROM pois WHERE trip_id = ? ORDER BY created_at', tripId);
}

export async function getPoi(db: SQLiteDatabase, id: number): Promise<Poi | null> {
  return db.getFirstAsync<Poi>('SELECT * FROM pois WHERE id = ?', id);
}

export async function createPoi(
  db: SQLiteDatabase,
  poi: { tripId: number; title: string; note: string; lat: number; lng: number }
): Promise<number> {
  const res = await db.runAsync(
    `INSERT INTO pois (uuid, trip_id, title, note, lat, lng, created_at) VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?)`,
    poi.tripId,
    poi.title,
    poi.note,
    poi.lat,
    poi.lng,
    Date.now()
  );
  return res.lastInsertRowId;
}

export async function updatePoi(
  db: SQLiteDatabase,
  id: number,
  poi: { title: string; note: string; lat: number; lng: number }
) {
  await db.runAsync(
    'UPDATE pois SET title = ?, note = ?, lat = ?, lng = ?, dirty = 1 WHERE id = ?',
    poi.title,
    poi.note,
    poi.lat,
    poi.lng,
    id
  );
}

export async function deletePoi(db: SQLiteDatabase, id: number) {
  await db.withTransactionAsync(async () => {
    await db.runAsync("INSERT INTO pending_deletes (kind, uuid) SELECT 'poi', uuid FROM pois WHERE id = ? AND on_server = 1", id);
    await db.runAsync('DELETE FROM pois WHERE id = ?', id);
  });
}

// ─── media ─────────────────────────────────────────────────────────────────
export async function listMedia(db: SQLiteDatabase, tripId: number): Promise<Media[]> {
  return db.getAllAsync<Media>('SELECT * FROM media WHERE trip_id = ? ORDER BY taken_at', tripId);
}

export async function getMedia(db: SQLiteDatabase, id: number): Promise<Media | null> {
  return db.getFirstAsync<Media>('SELECT * FROM media WHERE id = ?', id);
}

export async function createMedia(
  db: SQLiteDatabase,
  m: {
    tripId: number;
    kind: MediaKind;
    path: string;
    lat: number | null;
    lng: number | null;
    takenAt: number;
    durationMs: number | null;
  }
): Promise<number> {
  const res = await db.runAsync(
    `INSERT INTO media (uuid, trip_id, kind, path, lat, lng, taken_at, duration_ms) VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?)`,
    m.tripId,
    m.kind,
    m.path,
    m.lat,
    m.lng,
    m.takenAt,
    m.durationMs
  );
  return res.lastInsertRowId;
}

export async function updateMediaCaption(db: SQLiteDatabase, id: number, caption: string) {
  await db.runAsync('UPDATE media SET caption = ?, dirty = 1 WHERE id = ?', caption, id);
}

export async function deleteMedia(db: SQLiteDatabase, id: number) {
  const media = await getMedia(db, id);
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      "INSERT INTO pending_deletes (kind, uuid, remote_path) SELECT 'media', uuid, remote_path FROM media WHERE id = ? AND on_server = 1",
      id
    );
    await db.runAsync('DELETE FROM media WHERE id = ?', id);
  });
  if (media) deleteMediaFile(media.path);
}

// ─── group trips ───────────────────────────────────────────────────────────
export async function listMembers(db: SQLiteDatabase, tripId: number): Promise<TripMember[]> {
  return db.getAllAsync<TripMember>(
    "SELECT * FROM trip_members_local WHERE trip_id = ? ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'member' THEN 1 ELSE 2 END, joined_at, user_id",
    tripId
  );
}
