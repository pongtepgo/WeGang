import type { SupabaseClient } from '@supabase/supabase-js';
import type { SQLiteDatabase } from 'expo-sqlite';
import { deleteMediaFile } from '@/lib/media-files';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;

/** Supabase returns at most 1000 rows per request, so everything is read in pages. */
export const PAGE = 1000;

/** Server uuids come back dashed; local ids are 32 hex characters. */
export const normalizeUuid = (id: string) => id.replace(/-/g, '').toLowerCase();

/** Who added a row, as stored locally: null when it is me, otherwise the member's normalized user id. */
export function authorOf(rowUserId: string, me: string): string | null {
  const author = normalizeUuid(rowUserId);
  return author === normalizeUuid(me) ? null : author;
}

export const ms = (iso: string) => Date.parse(iso);

export function errorMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return String(e);
}

export function isNetworkError(e: unknown): boolean {
  return /network request failed|failed to fetch|network error|timed out/i.test(errorMessage(e));
}

export async function fetchAll(
  page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: unknown }>
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return rows;
}

const extOf = (path: string | null, kind: string) =>
  path && path.includes('.') ? path.slice(path.lastIndexOf('.')) : kind === 'photo' ? '.jpg' : '.mp4';

// ─── members ───────────────────────────────────────────────────────────────

export type MemberData = { members: Row[]; profiles: Map<string, Row> };

/** Loads profiles (name, avatar) for the given user ids into `into`, skipping ones already there. */
export async function loadProfiles(client: SupabaseClient, userIds: string[], into: Map<string, Row>) {
  const missing = [...new Set(userIds.map(normalizeUuid))].filter((id) => !into.has(id));
  for (let i = 0; i < missing.length; i += 100) {
    const { data, error } = await client.from('profiles').select('id,display_name,avatar_url,avatar_path').in('id', missing.slice(i, i + 100));
    if (error) throw error;
    for (const p of data ?? []) into.set(normalizeUuid(p.id), p);
  }
}

/** Members of the given server trips with their profiles. */
export async function fetchMembers(client: SupabaseClient, serverTripIds: string[]): Promise<MemberData> {
  const profiles = new Map<string, Row>();
  if (serverTripIds.length === 0) return { members: [], profiles };
  const members: Row[] = [];
  for (let i = 0; i < serverTripIds.length; i += 50) {
    const ids = serverTripIds.slice(i, i + 50);
    members.push(
      ...(await fetchAll((from, to) =>
        client.from('trip_members').select('*').in('trip_id', ids).order('trip_id').order('user_id').range(from, to)
      ))
    );
  }
  await loadProfiles(client, members.map((m) => m.user_id as string), profiles);
  return { members, profiles };
}

/** Replaces the cached member list of one trip. Former members (content only) are kept with role 'former'. */
export async function writeMembers(
  db: SQLiteDatabase,
  localTripId: number,
  serverTripId: string,
  data: MemberData,
  authorIds: string[]
) {
  await db.runAsync('DELETE FROM trip_members_local WHERE trip_id = ?', localTripId);
  const present = new Set<string>();
  for (const m of data.members) {
    if (normalizeUuid(m.trip_id) !== normalizeUuid(serverTripId)) continue;
    const user = normalizeUuid(m.user_id);
    present.add(user);
    const profile = data.profiles.get(user);
    await db.runAsync(
      'INSERT INTO trip_members_local (trip_id, user_id, role, joined_at, display_name, avatar_url, avatar_path) VALUES (?, ?, ?, ?, ?, ?, ?)',
      localTripId,
      user,
      m.role,
      ms(m.joined_at),
      profile?.display_name ?? '',
      profile?.avatar_url ?? null,
      profile?.avatar_path ?? null
    );
  }
  for (const author of new Set(authorIds)) {
    if (present.has(author)) continue;
    const profile = data.profiles.get(author);
    await db.runAsync(
      "INSERT OR IGNORE INTO trip_members_local (trip_id, user_id, role, joined_at, display_name, avatar_url, avatar_path) VALUES (?, ?, 'former', 0, ?, ?, ?)",
      localTripId,
      author,
      profile?.display_name ?? '',
      profile?.avatar_url ?? null,
      profile?.avatar_path ?? null
    );
  }
}

// ─── content written into the local database (caller wraps in a transaction) ──────────────────

export async function insertPois(db: SQLiteDatabase, localTripId: number, rows: Row[], me: string): Promise<number> {
  let added = 0;
  for (const p of rows) {
    const uuid = normalizeUuid(p.id);
    const author = authorOf(p.user_id, me);
    const existing = await db.getFirstAsync<{ id: number; author_id: string | null }>('SELECT id, author_id FROM pois WHERE uuid = ?', uuid);
    if (!existing) {
      await db.runAsync(
        'INSERT INTO pois (uuid, trip_id, title, note, lat, lng, created_at, dirty, on_server, author_id, type) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)',
        uuid, localTripId, p.title, p.note ?? '', p.lat, p.lng, ms(p.created_at), author, p.type ?? null
      );
      added++;
    } else if (existing.author_id !== null) {
      // Someone else's place: follow their edits. My own rows are never overwritten by a pull.
      await db.runAsync('UPDATE pois SET title = ?, note = ?, lat = ?, lng = ?, type = ? WHERE id = ?', p.title, p.note ?? '', p.lat, p.lng, p.type ?? null, existing.id);
    }
  }
  return added;
}

export async function insertMedia(db: SQLiteDatabase, localTripId: number, rows: Row[], me: string): Promise<number> {
  let added = 0;
  for (const m of rows) {
    const uuid = normalizeUuid(m.id);
    const author = authorOf(m.user_id, me);
    const remotePath: string | null = m.storage_path ?? null;
    const existing = await db.getFirstAsync<{ id: number; author_id: string | null }>('SELECT id, author_id FROM media WHERE uuid = ?', uuid);
    if (!existing) {
      await db.runAsync(
        `INSERT INTO media (uuid, trip_id, kind, path, lat, lng, taken_at, caption, duration_ms, remote_path, dirty, on_server, author_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`,
        uuid, localTripId, m.kind, `media/${localTripId}/${uuid}${extOf(remotePath, m.kind)}`, m.lat, m.lng,
        ms(m.taken_at), m.caption ?? '', m.duration_ms, remotePath, author
      );
      added++;
    } else if (existing.author_id !== null) {
      await db.runAsync(
        'UPDATE media SET caption = ?, lat = ?, lng = ?, remote_path = ? WHERE id = ?',
        m.caption ?? '', m.lat, m.lng, remotePath, existing.id
      );
    }
  }
  return added;
}

/** Inserts route points; points already present (same author, session, time) are skipped. */
export async function insertPoints(db: SQLiteDatabase, localTripId: number, rows: Row[], me: string): Promise<number> {
  if (rows.length === 0) return 0;
  const insert = await db.prepareAsync(
    'INSERT OR IGNORE INTO track_points (trip_id, session, lat, lng, alt, accuracy, speed, ts, synced, author_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)'
  );
  try {
    for (const p of rows) {
      await insert.executeAsync([localTripId, p.session, p.lat, p.lng, p.alt, p.accuracy, p.speed, ms(p.ts), authorOf(p.user_id, me)]);
    }
  } finally {
    await insert.finalizeAsync();
  }
  return rows.length;
}

/**
 * Removes other members' places and media that no longer exist on the server.
 * `rows` must be the complete set of other members' rows for the trip.
 */
export async function removeVanishedOthers(db: SQLiteDatabase, localTripId: number, poiRows: Row[], mediaRows: Row[]): Promise<number> {
  let removed = 0;
  const keepPois = new Set(poiRows.map((p) => normalizeUuid(p.id)));
  const keepMedia = new Set(mediaRows.map((m) => normalizeUuid(m.id)));
  const pois = await db.getAllAsync<{ id: number; uuid: string }>('SELECT id, uuid FROM pois WHERE trip_id = ? AND author_id IS NOT NULL', localTripId);
  for (const p of pois) {
    if (keepPois.has(p.uuid)) continue;
    await db.runAsync('DELETE FROM pois WHERE id = ?', p.id);
    removed++;
  }
  const media = await db.getAllAsync<{ id: number; uuid: string; path: string }>('SELECT id, uuid, path FROM media WHERE trip_id = ? AND author_id IS NOT NULL', localTripId);
  for (const m of media) {
    if (keepMedia.has(m.uuid)) continue;
    await db.runAsync('DELETE FROM media WHERE id = ?', m.id);
    deleteMediaFile(m.path);
    removed++;
  }
  return removed;
}

// ─── trip plan ─────────────────────────────────────────────────────────────

/** 'restore': the trip is new here, insert everything. 'mine': my own plan, only the ticks come from the server. 'shared': someone else's plan, follow it completely. */
export type PlanMode = 'restore' | 'mine' | 'shared';

/**
 * Brings plan stops from the server into a local trip (caller wraps in a transaction).
 * `rows` must be the complete plan of the trip. A tick I made here that is not sent yet (done_dirty = 1)
 * is never overwritten. Returns how many stops were added or removed.
 */
export async function applyPlanStops(db: SQLiteDatabase, localTripId: number, rows: Row[], me: string, mode: PlanMode): Promise<number> {
  let changed = 0;
  const existing = new Map(
    (await db.getAllAsync<{ id: number; uuid: string; done_dirty: number }>('SELECT id, uuid, done_dirty FROM plan_stops WHERE trip_id = ?', localTripId)).map((r) => [r.uuid, r])
  );
  for (const r of rows) {
    const uuid = normalizeUuid(r.id);
    const doneAt: number | null = r.done_at ? ms(r.done_at) : null;
    const doneBy: string | null = doneAt !== null && r.done_by ? authorOf(r.done_by, me) : null;
    const ex = existing.get(uuid);
    if (!ex) {
      if (mode === 'mine') continue; // deleted here (or not mine to bring back): leave it
      await db.runAsync(
        `INSERT INTO plan_stops (uuid, trip_id, kind, title, note, lat, lng, position, planned_at, done_at, done_by, done_dirty, dirty, on_server, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?)`,
        uuid, localTripId, r.kind, r.title, r.note ?? '', r.lat, r.lng, r.position, r.planned_at ? ms(r.planned_at) : null, doneAt, doneBy, ms(r.created_at)
      );
      changed++;
      continue;
    }
    if (mode === 'shared') {
      await db.runAsync(
        'UPDATE plan_stops SET kind = ?, title = ?, note = ?, lat = ?, lng = ?, position = ?, planned_at = ? WHERE id = ?',
        r.kind, r.title, r.note ?? '', r.lat, r.lng, r.position, r.planned_at ? ms(r.planned_at) : null, ex.id
      );
    }
    if (ex.done_dirty === 0) await db.runAsync('UPDATE plan_stops SET done_at = ?, done_by = ? WHERE id = ?', doneAt, doneBy, ex.id);
  }
  if (mode === 'shared') {
    const keep = new Set(rows.map((r) => normalizeUuid(r.id)));
    for (const [uuid, ex] of existing) {
      if (keep.has(uuid)) continue;
      await db.runAsync('DELETE FROM plan_stops WHERE id = ?', ex.id);
      changed++;
    }
  }
  return changed;
}

/** The complete plan of a server trip, in order. */
export async function fetchPlan(client: SupabaseClient, serverTripId: string): Promise<Row[]> {
  return fetchAll((from, to) => client.from('plan_stops').select('*').eq('trip_id', serverTripId).order('position').order('id').range(from, to));
}

// ─── place types ───────────────────────────────────────────────────────────

/** Every custom type I can see: mine, and the lists of owners of trips I am in (the server decides). */
export async function fetchPoiTypes(client: SupabaseClient): Promise<Row[]> {
  return fetchAll((from, to) => client.from('poi_types').select('*').order('user_id').order('position').order('id').range(from, to));
}

/**
 * Stores received types (caller wraps in a transaction). `rows` must be the complete set.
 *  - other people's types replace what is stored for them (new, renamed, and deleted ones)
 *  - my own types are only brought back with `includeMine` (after a reinstall); a type I deleted here
 *    that is still waiting to be deleted on the server is not brought back
 * Returns how many types were added or removed.
 */
export async function applyPoiTypes(db: SQLiteDatabase, rows: Row[], me: string, includeMine: boolean): Promise<number> {
  let changed = 0;
  const mine = normalizeUuid(me);
  const others = rows.filter((r) => normalizeUuid(r.user_id) !== mine);
  const keep = new Set<string>();
  for (const r of others) {
    const uuid = normalizeUuid(r.id);
    keep.add(uuid);
    const owner = normalizeUuid(r.user_id);
    const existing = await db.getFirstAsync<{ id: number }>('SELECT id FROM poi_types WHERE uuid = ? AND owner_id IS NOT NULL', uuid);
    if (existing) {
      await db.runAsync('UPDATE poi_types SET name = ?, name_th = ?, name_en = ?, emoji = ?, color = ?, position = ?, owner_id = ? WHERE id = ?', r.name, r.name_th ?? null, r.name_en ?? null, r.emoji, r.color, r.position, owner, existing.id);
    } else {
      await db.runAsync(
        'INSERT INTO poi_types (uuid, owner_id, name, name_th, name_en, emoji, color, position, dirty, on_server, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)',
        uuid, owner, r.name, r.name_th ?? null, r.name_en ?? null, r.emoji, r.color, r.position, ms(r.created_at)
      );
      changed++;
    }
  }
  for (const old of await db.getAllAsync<{ id: number; uuid: string }>('SELECT id, uuid FROM poi_types WHERE owner_id IS NOT NULL')) {
    if (keep.has(old.uuid)) continue;
    await db.runAsync('DELETE FROM poi_types WHERE id = ?', old.id);
    changed++;
  }
  if (includeMine) {
    const pending = new Set((await db.getAllAsync<{ uuid: string }>("SELECT uuid FROM pending_deletes WHERE kind = 'poitype'")).map((r) => r.uuid));
    for (const r of rows.filter((x) => normalizeUuid(x.user_id) === mine)) {
      const uuid = normalizeUuid(r.id);
      if (pending.has(uuid) || (await db.getFirstAsync('SELECT 1 FROM poi_types WHERE uuid = ?', uuid))) continue;
      await db.runAsync(
        'INSERT INTO poi_types (uuid, owner_id, name, name_th, name_en, emoji, color, position, dirty, on_server, created_at) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 0, 1, ?)',
        uuid, r.name, r.name_th ?? null, r.name_en ?? null, r.emoji, r.color, r.position, ms(r.created_at)
      );
      changed++;
    }
  }
  return changed;
}
