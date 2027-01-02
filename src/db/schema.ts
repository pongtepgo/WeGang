import type { SQLiteDatabase } from 'expo-sqlite';
import { splitLegacyName } from '@/lib/poi-types';

export const DB_NAME = 'wegang.db';
const DB_VERSION = 8;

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

/**
 * v3: group trips.
 *  - trips.owner_id: user id of the trip owner when someone else owns it (NULL = I own it)
 *  - trips.access_lost: 1 = I was removed from a shared trip; the local copy is kept but no longer synced
 *  - trips.pulled_at: server time up to which other members' route points were pulled
 *  - author_id on pois / media / track_points: user id of the member who added the row (NULL = me)
 *  - trip_members_local: cached member list with display names, used for colours and attribution
 *  - pending_deletes.kind 'leave': leave a shared trip owned by someone else (server-side leave_trip)
 * User ids are stored as 32 hex characters (dashes removed), like uuid.
 */
export const MIGRATION_V3_SQL = `
  ALTER TABLE trips ADD COLUMN owner_id TEXT;
  ALTER TABLE trips ADD COLUMN access_lost INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE trips ADD COLUMN pulled_at TEXT;
  ALTER TABLE pois ADD COLUMN author_id TEXT;
  ALTER TABLE media ADD COLUMN author_id TEXT;
  ALTER TABLE track_points ADD COLUMN author_id TEXT;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_points_author
    ON track_points(trip_id, author_id, session, ts) WHERE author_id IS NOT NULL;
  ALTER TABLE pending_deletes RENAME TO pending_deletes_v2;
  CREATE TABLE pending_deletes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('trip', 'poi', 'media', 'leave')),
    uuid TEXT NOT NULL,
    remote_path TEXT
  );
  INSERT INTO pending_deletes (id, kind, uuid, remote_path) SELECT id, kind, uuid, remote_path FROM pending_deletes_v2;
  DROP TABLE pending_deletes_v2;
  CREATE TABLE IF NOT EXISTS trip_members_local (
    trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    joined_at INTEGER NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    avatar_url TEXT,
    PRIMARY KEY (trip_id, user_id)
  );
`;

/**
 * v4: trip plan.
 *  - plan_stops: stops planned before the trip (start, meeting point, sights, rest, fuel, destination, other).
 *    The owner writes them (dirty / on_server like other synced rows); members only receive them.
 *    done_at / done_by: ticked as reached, by anyone in the trip. done_by is a user id (32 hex), NULL = me.
 *    done_dirty = 1: the tick changed here and still has to be sent (a separate server call, because
 *    members may tick but not edit).
 *  - pending_deletes.kind 'plan': a stop deleted here that still exists on the server
 */
export const MIGRATION_V4_SQL = `
  CREATE TABLE IF NOT EXISTS plan_stops (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL,
    trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    position INTEGER NOT NULL,
    planned_at INTEGER,
    done_at INTEGER,
    done_by TEXT,
    done_dirty INTEGER NOT NULL DEFAULT 0,
    dirty INTEGER NOT NULL DEFAULT 1,
    on_server INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_plan_stops_uuid ON plan_stops(uuid);
  CREATE INDEX IF NOT EXISTS idx_plan_stops_trip ON plan_stops(trip_id, position);
  ALTER TABLE pending_deletes RENAME TO pending_deletes_v3;
  CREATE TABLE pending_deletes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('trip', 'poi', 'media', 'leave', 'plan')),
    uuid TEXT NOT NULL,
    remote_path TEXT
  );
  INSERT INTO pending_deletes (id, kind, uuid, remote_path) SELECT id, kind, uuid, remote_path FROM pending_deletes_v3;
  DROP TABLE pending_deletes_v3;
`;

/**
 * v5: place types.
 *  - pois.type: a built-in key ("cafe") or the id of a custom type (32 hex characters); NULL = general
 *  - poi_types: custom types. owner_id NULL = mine (I write them, they are backed up); otherwise the
 *    trip owner's types, received read-only so places of that trip can show and use them
 *  - pending_deletes.kind 'poitype': a custom type deleted here that still exists on the server
 */
export const MIGRATION_V5_SQL = `
  ALTER TABLE pois ADD COLUMN type TEXT;
  CREATE TABLE IF NOT EXISTS poi_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uuid TEXT NOT NULL,
    owner_id TEXT,
    name TEXT NOT NULL,
    emoji TEXT NOT NULL,
    color TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    dirty INTEGER NOT NULL DEFAULT 1,
    on_server INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_poi_types_uuid ON poi_types(uuid);
  CREATE INDEX IF NOT EXISTS idx_poi_types_owner ON poi_types(owner_id, position);
  ALTER TABLE pending_deletes RENAME TO pending_deletes_v4;
  CREATE TABLE pending_deletes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('trip', 'poi', 'media', 'leave', 'plan', 'poitype')),
    uuid TEXT NOT NULL,
    remote_path TEXT
  );
  INSERT INTO pending_deletes (id, kind, uuid, remote_path) SELECT id, kind, uuid, remote_path FROM pending_deletes_v4;
  DROP TABLE pending_deletes_v4;
`;

/**
 * v6: custom place types get a Thai and an English name (both optional; `name` stays as the fallback).
 * The older single name is sorted into one of them by backfillTypeNames(), run right after this SQL.
 */
export const MIGRATION_V6_SQL = `
  ALTER TABLE poi_types ADD COLUMN name_th TEXT;
  ALTER TABLE poi_types ADD COLUMN name_en TEXT;
`;

/** v7: departure time and reminders. remind_muted is only this phone's choice and is never synced. */
export const MIGRATION_V7_SQL = `
  ALTER TABLE trips ADD COLUMN depart_at INTEGER;
  ALTER TABLE trips ADD COLUMN remind_offsets TEXT NOT NULL DEFAULT '';
  ALTER TABLE trips ADD COLUMN remind_muted INTEGER NOT NULL DEFAULT 0;
`;
/** v8: a member's uploaded profile picture (path in the private avatars bucket; shown to trip friends). */
export const MIGRATION_V8_SQL = `
  ALTER TABLE trip_members_local ADD COLUMN avatar_path TEXT;
`;
/** Thai letters make an older name the Thai name, anything else the English name (the server does the same). */
export async function backfillTypeNames(db: { getAllAsync: SQLiteDatabase['getAllAsync']; runAsync: SQLiteDatabase['runAsync'] }) {
  const rows = await db.getAllAsync<{ id: number; name: string }>('SELECT id, name FROM poi_types WHERE name_th IS NULL AND name_en IS NULL');
  for (const row of rows) {
    const { nameTh, nameEn } = splitLegacyName(row.name);
    await db.runAsync('UPDATE poi_types SET name_th = ?, name_en = ? WHERE id = ?', nameTh, nameEn, row.id);
  }
}

/** Runs once per app start on the provider's connection. Creates/migrates tables. */
export async function migrateDb(db: SQLiteDatabase) {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  if (current >= DB_VERSION) return;

  await db.withExclusiveTransactionAsync(async (txn) => {
    if (current < 1) await txn.execAsync(MIGRATION_V1_SQL);
    if (current < 2) await txn.execAsync(MIGRATION_V2_SQL);
    if (current < 3) await txn.execAsync(MIGRATION_V3_SQL);
    if (current < 4) await txn.execAsync(MIGRATION_V4_SQL);
    if (current < 5) await txn.execAsync(MIGRATION_V5_SQL);
    if (current < 6) {
      await txn.execAsync(MIGRATION_V6_SQL);
      await backfillTypeNames(txn);
    }
    if (current < 7) await txn.execAsync(MIGRATION_V7_SQL);
    if (current < 8) await txn.execAsync(MIGRATION_V8_SQL);
    await txn.execAsync(`PRAGMA user_version = ${DB_VERSION}`);
  });
}
