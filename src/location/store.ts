import * as Location from 'expo-location';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { DB_NAME } from '@/db/schema';
import { MAX_ACCURACY_M, type QualityPreset } from './presets';

export const KV_ACTIVE_TRIP = 'recording.tripId';
export const KV_ACTIVE_SESSION = 'recording.session';
/** Quality preset and notification text of the current recording, so the location service can be restarted without the screen. */
export const KV_ACTIVE_OPTIONS = 'recording.options';

export type ActiveRecording = { tripId: number; session: number };
export type Notice = { title: string; body: string };
export type RecordingOptions = { preset: QualityPreset; notice: Notice };

export async function readRecordingOptions(): Promise<RecordingOptions | null> {
  return withDb(async (db) => {
    const raw = await kvGet(db, KV_ACTIVE_OPTIONS);
    try {
      return raw ? (JSON.parse(raw) as RecordingOptions) : null;
    } catch {
      return null;
    }
  });
}

export async function withDb<T>(fn: (db: SQLiteDatabase) => Promise<T>): Promise<T> {
  // The background task runs without React context, so it opens its own connection.
  const db = await openDatabaseAsync(DB_NAME);
  try {
    await db.execAsync('PRAGMA busy_timeout = 5000;');
    return await fn(db);
  } finally {
    await db.closeAsync();
  }
}

export async function kvGet(db: SQLiteDatabase, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string | null }>('SELECT value FROM kv WHERE key = ?', key);
  return row?.value ?? null;
}

export async function readActiveRecording(): Promise<ActiveRecording | null> {
  return withDb(async (db) => {
    const trip = await kvGet(db, KV_ACTIVE_TRIP);
    const session = await kvGet(db, KV_ACTIVE_SESSION);
    if (!trip || !session) return null;
    return { tripId: Number(trip), session: Number(session) };
  });
}

/** Marks a trip as recording and returns the new session number. */
export async function beginRecording(tripId: number, options: RecordingOptions): Promise<ActiveRecording> {
  return withDb(async (db) => {
    const row = await db.getFirstAsync<{ next: number }>(
      'SELECT COALESCE(MAX(session), 0) + 1 AS next FROM track_points WHERE trip_id = ?',
      tripId
    );
    const session = row?.next ?? 1;
    await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', KV_ACTIVE_TRIP, String(tripId));
    await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', KV_ACTIVE_SESSION, String(session));
    await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', KV_ACTIVE_OPTIONS, JSON.stringify(options));
    return { tripId, session };
  });
}

export async function endRecording() {
  await withDb(async (db) => {
    await db.runAsync('DELETE FROM kv WHERE key IN (?, ?, ?)', KV_ACTIVE_TRIP, KV_ACTIVE_SESSION, KV_ACTIVE_OPTIONS);
  });
}

/** Stores location fixes for whichever trip is currently recording. */
export async function appendLocations(locations: Location.LocationObject[]) {
  await withDb(async (db) => {
    const tripId = await kvGet(db, KV_ACTIVE_TRIP);
    const session = await kvGet(db, KV_ACTIVE_SESSION);
    if (!tripId || !session) return;
    await db.withTransactionAsync(async () => {
      for (const loc of locations) {
        const { latitude, longitude, altitude, accuracy, speed } = loc.coords;
        if (accuracy !== null && accuracy > MAX_ACCURACY_M) continue;
        await db.runAsync(
          'INSERT INTO track_points (trip_id, session, lat, lng, alt, accuracy, speed, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          Number(tripId),
          Number(session),
          latitude,
          longitude,
          altitude,
          accuracy,
          speed,
          loc.timestamp
        );
      }
    });
  });
}
