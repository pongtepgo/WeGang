import type { SQLiteDatabase } from 'expo-sqlite';

export const DB_NAME = 'wegang.db';
const DB_VERSION = 2;

export const MIGRATION_V1_SQL = `
  CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT
  );
  CREATE TABLE IF NOT EXISTS trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS track_points (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    session INTEGER NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    alt REAL,
    accuracy REAL,
    speed REAL,
    ts INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_points_trip ON track_points(trip_id, session, ts);
  CREATE TABLE IF NOT EXISTS pois (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_pois_trip ON pois(trip_id);
  CREATE TABLE IF NOT EXISTS media (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('photo', 'video')),
    path TEXT NOT NULL,
    lat REAL,
    lng REAL,
    taken_at INTEGER NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    duration_ms INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_media_trip ON media(trip_id);
`;

/**
 * v2: backup/sync bookkeeping.
 *  - uuid: stable id shared with the server (32 hex chars, accepted by Postgres uuid)
 *  - dirty: 1 = changed locally and needs to be pushed
 *  - on_server: 1 = the row already exists on the server (so deleting it needs a server delete)
 *  - track_points.synced: 1 = uploaded
 *  - media.remote_path: object path in the Storage bucket once the file is uploaded
 *  - pending_deletes: deletions still to be applied on the server
 * Existing rows get a fresh uuid and dirty = 1, so the first sync uploads everything.
 */
export const MIGRATION_V2_SQL = `
  ALTER TABLE trips ADD COLUMN uuid TEXT;
  ALTER TABLE trips ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE trips ADD COLUMN on_server INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE pois ADD COLUMN uuid TEXT;
  ALTER TABLE pois ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE pois ADD COLUMN on_server INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE media ADD COLUMN uuid TEXT;
  ALTER TABLE media ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE media ADD COLUMN on_server INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE media ADD COLUMN remote_path TEXT;
  ALTER TABLE track_points ADD COLUMN synced INTEGER NOT NULL DEFAULT 0;
  UPDATE trips SET uuid = lower(hex(randomblob(16))) WHERE uuid IS NULL;
  UPDATE pois SET uuid = lower(hex(randomblob(16))) WHERE uuid IS NULL;
  UPDATE media SET uuid = lower(hex(randomblob(16))) WHERE uuid IS NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_trips_uuid ON trips(uuid);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_pois_uuid ON pois(uuid);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_media_uuid ON media(uuid);
  CREATE INDEX IF NOT EXISTS idx_points_unsynced ON track_points(trip_id, synced);
  CREATE TABLE IF NOT EXISTS pending_deletes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('trip', 'poi', 'media')),
    uuid TEXT NOT NULL,
    remote_path TEXT
  );
`;

/** Runs once per app start on the provider's connection. Creates/migrates tables. */
export async function migrateDb(db: SQLiteDatabase) {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  if (current >= DB_VERSION) return;

  await db.withExclusiveTransactionAsync(async (txn) => {
    if (current < 1) await txn.execAsync(MIGRATION_V1_SQL);
    if (current < 2) await txn.execAsync(MIGRATION_V2_SQL);
    await txn.execAsync(`PRAGMA user_version = ${DB_VERSION}`);
  });
}
