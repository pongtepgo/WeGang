import type { SQLiteDatabase } from 'expo-sqlite';
import { distanceOfSessions, groupBySession } from '@/lib/geo';
import { deleteMediaFile, deleteTripMediaFolder } from '@/lib/media-files';
import { serializeOffsets } from '@/lib/reminders';
import { MAX_PLAN_STOPS, nextPosition, repack, swapPositions, validateStop } from '@/lib/plan';
import { MAX_CUSTOM_TYPES, nextTypePosition, parseHidden, primaryTypeName, validateType, type BuiltinKey } from '@/lib/poi-types';
import type { Media, MediaKind, PlanKind, PlanStop, Poi, PoiType, TrackPoint, Trip, TripMember, TripSummary } from './types';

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

export type TripDeparture = { departAt: number | null; remindOffsets: number[] };
export async function createTrip(db: SQLiteDatabase, name: string, note: string, departure?: TripDeparture): Promise<number> {
  const now = Date.now();
  const res = await db.runAsync(
    `INSERT INTO trips (uuid, name, note, created_at, updated_at, depart_at, remind_offsets) VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?)`,
    name,
    note,
    now,
    now,
    departure?.departAt ?? null,
    departure?.departAt ? serializeOffsets(departure.remindOffsets) : ''
  );
  return res.lastInsertRowId;
}
/** Owner edits a trip: name, note, departure time and reminders. The trip is marked for upload. */
export async function updateTrip(db: SQLiteDatabase, id: number, name: string, note: string, departure: TripDeparture) {
  await db.runAsync(
    'UPDATE trips SET name = ?, note = ?, depart_at = ?, remind_offsets = ?, updated_at = ?, dirty = 1 WHERE id = ?',
    name,
    note,
    departure.departAt,
    departure.departAt ? serializeOffsets(departure.remindOffsets) : '',
    Date.now(),
    id
  );
}
/** This phone only: stop (or resume) reminding for a trip. Not synced. */
export async function setRemindMuted(db: SQLiteDatabase, id: number, muted: boolean) {
  await db.runAsync('UPDATE trips SET remind_muted = ? WHERE id = ?', muted ? 1 : 0, id);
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
    await db.runAsync('DELETE FROM plan_stops WHERE trip_id = ?', id);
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
  poi: { tripId: number; title: string; note: string; lat: number; lng: number; type?: string | null }
): Promise<number> {
  const res = await db.runAsync(
    `INSERT INTO pois (uuid, trip_id, title, note, lat, lng, created_at, type) VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?)`,
    poi.tripId,
    poi.title,
    poi.note,
    poi.lat,
    poi.lng,
    Date.now(),
    poi.type ?? null
  );
  return res.lastInsertRowId;
}
/** `type` undefined keeps the place's type; null makes it general. */
export async function updatePoi(
  db: SQLiteDatabase,
  id: number,
  poi: { title: string; note: string; lat: number; lng: number; type?: string | null }
) {
  await db.runAsync(
    `UPDATE pois SET title = ?, note = ?, lat = ?, lng = ?, ${poi.type === undefined ? '' : 'type = ?, '}dirty = 1 WHERE id = ?`,
    poi.title,
    poi.note,
    poi.lat,
    poi.lng,
    ...(poi.type === undefined ? [] : [poi.type]),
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

// ─── trip plan ─────────────────────────────────────────────────────────────
export type PlanStopInput = { kind: PlanKind; title: string; note: string; lat: number; lng: number; plannedAt: number | null };

export type PlanErrorReason = 'not_owner' | 'too_many' | 'title' | 'kind' | 'location' | 'not_found';

export class PlanError extends Error {
  reason: PlanErrorReason;
  constructor(reason: PlanErrorReason) {
    super(reason);
    this.reason = reason;
  }
}

export async function listPlanStops(db: SQLiteDatabase, tripId: number): Promise<PlanStop[]> {
  return db.getAllAsync<PlanStop>('SELECT * FROM plan_stops WHERE trip_id = ? ORDER BY position, id', tripId);
}

export async function getPlanStop(db: SQLiteDatabase, id: number): Promise<PlanStop | null> {
  return db.getFirstAsync<PlanStop>('SELECT * FROM plan_stops WHERE id = ?', id);
}

/** Only the trip owner writes the plan; members receive it. */
async function requireOwnTrip(db: SQLiteDatabase, tripId: number) {
  const trip = await db.getFirstAsync<{ owner_id: string | null; access_lost: number }>('SELECT owner_id, access_lost FROM trips WHERE id = ?', tripId);
  if (!trip) throw new PlanError('not_found');
  if (trip.owner_id !== null || trip.access_lost === 1) throw new PlanError('not_owner');
}

async function tripOfStop(db: SQLiteDatabase, id: number): Promise<number> {
  const row = await db.getFirstAsync<{ trip_id: number }>('SELECT trip_id FROM plan_stops WHERE id = ?', id);
  if (!row) throw new PlanError('not_found');
  return row.trip_id;
}

function checkInput(input: PlanStopInput) {
  const problem = validateStop({ title: input.title, kind: input.kind, lat: input.lat, lng: input.lng });
  if (problem) throw new PlanError(problem);
}

export async function createPlanStop(db: SQLiteDatabase, tripId: number, input: PlanStopInput): Promise<number> {
  await requireOwnTrip(db, tripId);
  checkInput(input);
  let id = 0;
  await db.withTransactionAsync(async () => {
    const stops = await listPlanStops(db, tripId);
    if (stops.length >= MAX_PLAN_STOPS) throw new PlanError('too_many');
    const res = await db.runAsync(
      `INSERT INTO plan_stops (uuid, trip_id, kind, title, note, lat, lng, position, planned_at, created_at)
       VALUES (lower(hex(randomblob(16))), ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      tripId, input.kind, input.title.trim(), input.note.trim(), input.lat, input.lng, nextPosition(stops), input.plannedAt, Date.now()
    );
    id = res.lastInsertRowId;
  });
  return id;
}

export async function updatePlanStop(db: SQLiteDatabase, id: number, input: PlanStopInput) {
  await requireOwnTrip(db, await tripOfStop(db, id));
  checkInput(input);
  await db.runAsync(
    'UPDATE plan_stops SET kind = ?, title = ?, note = ?, lat = ?, lng = ?, planned_at = ?, dirty = 1 WHERE id = ?',
    input.kind, input.title.trim(), input.note.trim(), input.lat, input.lng, input.plannedAt, id
  );
}

export async function deletePlanStop(db: SQLiteDatabase, id: number) {
  const tripId = await tripOfStop(db, id);
  await requireOwnTrip(db, tripId);
  await db.withTransactionAsync(async () => {
    const stop = await getPlanStop(db, id);
    if (stop?.on_server) await db.runAsync("INSERT INTO pending_deletes (kind, uuid) VALUES ('plan', ?)", stop.uuid);
    await db.runAsync('DELETE FROM plan_stops WHERE id = ?', id);
    for (const change of repack(await listPlanStops(db, tripId))) {
      await db.runAsync('UPDATE plan_stops SET position = ?, dirty = 1 WHERE id = ?', change.position, change.id);
    }
  });
}

/** Moves a stop one place earlier (-1) or later (+1). Does nothing at the ends of the list. */
export async function movePlanStop(db: SQLiteDatabase, id: number, dir: -1 | 1) {
  const tripId = await tripOfStop(db, id);
  await requireOwnTrip(db, tripId);
  await db.withTransactionAsync(async () => {
    const changes = swapPositions(await listPlanStops(db, tripId), id, dir);
    if (!changes) return;
    for (const c of changes) await db.runAsync('UPDATE plan_stops SET position = ?, dirty = 1 WHERE id = ?', c.position, c.id);
  });
}

/** Ticks a stop as reached (or unticks it). Anyone in the trip can; the change is sent at the next sync. */
export async function setPlanStopDone(db: SQLiteDatabase, id: number, done: boolean) {
  await db.runAsync('UPDATE plan_stops SET done_at = ?, done_by = NULL, done_dirty = 1 WHERE id = ?', done ? Date.now() : null, id);
}

// ─── place types ───────────────────────────────────────────────────────────
export type PoiTypeInput = { nameTh: string; nameEn: string; emoji: string; color: string };
export type PoiTypeErrorReason = 'name' | 'emoji' | 'color' | 'too_many' | 'not_found';

export class PoiTypeError extends Error {
  reason: PoiTypeErrorReason;
  constructor(reason: PoiTypeErrorReason) {
    super(reason);
    this.reason = reason;
  }
}

/** Custom types of one person: `ownerId` null = mine, otherwise a trip owner's (received from the server). */
export async function listPoiTypes(db: SQLiteDatabase, ownerId: string | null): Promise<PoiType[]> {
  return db.getAllAsync<PoiType>('SELECT * FROM poi_types WHERE owner_id IS ? ORDER BY position, id', ownerId);
}

export async function createPoiType(db: SQLiteDatabase, input: PoiTypeInput): Promise<number> {
  const problem = validateType(input);
  if (problem) throw new PoiTypeError(problem);
  let id = 0;
  await db.withTransactionAsync(async () => {
    const mine = await listPoiTypes(db, null);
    if (mine.length >= MAX_CUSTOM_TYPES) throw new PoiTypeError('too_many');
    const res = await db.runAsync(
      'INSERT INTO poi_types (uuid, owner_id, name, name_th, name_en, emoji, color, position, created_at) VALUES (lower(hex(randomblob(16))), NULL, ?, ?, ?, ?, ?, ?, ?)',
      primaryTypeName(input.nameTh, input.nameEn), input.nameTh.trim() || null, input.nameEn.trim() || null, input.emoji.trim(), input.color, nextTypePosition(mine), Date.now()
    );
    id = res.lastInsertRowId;
  });
  return id;
}

export async function updatePoiType(db: SQLiteDatabase, id: number, input: PoiTypeInput) {
  const problem = validateType(input);
  if (problem) throw new PoiTypeError(problem);
  const res = await db.runAsync(
    'UPDATE poi_types SET name = ?, name_th = ?, name_en = ?, emoji = ?, color = ?, dirty = 1 WHERE id = ? AND owner_id IS NULL',
    primaryTypeName(input.nameTh, input.nameEn), input.nameTh.trim() || null, input.nameEn.trim() || null, input.emoji.trim(), input.color, id
  );
  if (res.changes === 0) throw new PoiTypeError('not_found');
}

/**
 * Deletes one of my types. My places of that type become general; other people's places of that
 * type simply show as general once they receive the change (an unknown type means general).
 */
export async function deletePoiType(db: SQLiteDatabase, id: number) {
  await db.withTransactionAsync(async () => {
    const type = await db.getFirstAsync<PoiType>('SELECT * FROM poi_types WHERE id = ? AND owner_id IS NULL', id);
    if (!type) throw new PoiTypeError('not_found');
    if (type.on_server) await db.runAsync("INSERT INTO pending_deletes (kind, uuid) VALUES ('poitype', ?)", type.uuid);
    await db.runAsync('UPDATE pois SET type = NULL, dirty = 1 WHERE type = ? AND author_id IS NULL', type.uuid);
    await db.runAsync('DELETE FROM poi_types WHERE id = ?', id);
  });
}

const KV_HIDDEN_TYPES = 'poi.hiddenBuiltins';
export async function getHiddenBuiltins(db: SQLiteDatabase): Promise<BuiltinKey[]> {
  return parseHidden(await getKv(db, KV_HIDDEN_TYPES));
}
export async function setHiddenBuiltins(db: SQLiteDatabase, hidden: BuiltinKey[]) {
  await setKv(db, KV_HIDDEN_TYPES, hidden.length === 0 ? null : JSON.stringify(hidden));
}
