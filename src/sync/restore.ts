import type { SupabaseClient } from '@supabase/supabase-js';
import { Directory, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { Media } from '@/db/types';
import { serializeOffsets } from '@/lib/reminders';
import { STORAGE_BUCKET } from '@/lib/supabase';
import { ensureSyncOwner } from './engine';
import {
  applyPlanStops,
  applyPoiTypes,
  authorOf,
  errorMessage,
  fetchAll,
  fetchPlan,
  fetchPoiTypes,
  fetchMembers,
  insertMedia,
  insertPois,
  insertPoints,
  isNetworkError,
  loadProfiles,
  ms,
  normalizeUuid,
  writeMembers,
  type MemberData,
  type Row,
} from './ingest';

export type RestoreSummary = {
  trips: number;
  pois: number;
  media: number;
  points: number;
  files: number;
  errors: string[];
};

/**
 * Brings back trips that are on the server but missing on this device (for example after
 * reinstalling the app), including trips other people share with me. Existing local trips are
 * never touched. Safe to run repeatedly: each trip is inserted in one transaction, and missing
 * media files are downloaded in a separate pass that can resume.
 */
export async function restoreFromCloud(
  db: SQLiteDatabase,
  client: SupabaseClient,
  userId: string,
  onStep?: (step: 'restore-trips' | 'restore-files') => void
): Promise<RestoreSummary> {
  const summary: RestoreSummary = { trips: 0, pois: 0, media: 0, points: 0, files: 0, errors: [] };
  await ensureSyncOwner(db, userId);

  try {
    onStep?.('restore-trips');
    const serverTrips = await fetchAll((from, to) =>
      client.from('trips').select('*').order('created_at', { ascending: true }).order('id').range(from, to)
    );
    const memberData = await fetchMembers(client, serverTrips.map((t) => t.id as string));

    // My own place types, and the lists of owners of trips shared with me.
    const types = await fetchPoiTypes(client);
    await db.withTransactionAsync(async () => {
      await applyPoiTypes(db, types, userId, true);
    });

    const missing = await tripsMissingLocally(db, serverTrips);
    for (const trip of missing) {
      try {
        await restoreTrip(db, client, trip, summary, userId, memberData);
      } catch (e) {
        summary.errors.push(`${trip.name ?? trip.id}: ${errorMessage(e)}`);
        if (isNetworkError(e)) throw e;
      }
    }
  } catch (e) {
    if (summary.errors.length === 0 || !isNetworkError(e)) summary.errors.push(errorMessage(e));
    return summary;
  }

  try {
    onStep?.('restore-files');
    summary.files += await downloadMissingFiles(db, client, summary.errors);
  } catch (e) {
    summary.errors.push(`files: ${errorMessage(e)}`);
  }
  return summary;
}

/** Server trips that have no local copy and that I have not deleted/left on this device. */
export async function tripsMissingLocally(db: SQLiteDatabase, serverTrips: Row[]): Promise<Row[]> {
  const localUuids = new Set((await db.getAllAsync<{ uuid: string }>('SELECT uuid FROM trips')).map((r) => r.uuid));
  // Trips deleted (or left) on this device whose server-side action is still pending must not come back.
  const pending = new Set(
    (await db.getAllAsync<{ uuid: string }>("SELECT uuid FROM pending_deletes WHERE kind IN ('trip', 'leave')")).map((r) => r.uuid)
  );
  return serverTrips.filter((t) => {
    const uuid = normalizeUuid(t.id);
    return !localUuids.has(uuid) && !pending.has(uuid);
  });
}

/** Downloads one server trip into the local database in a single transaction. */
export async function restoreTrip(
  db: SQLiteDatabase,
  client: SupabaseClient,
  trip: Row,
  summary: Pick<RestoreSummary, 'trips' | 'pois' | 'media' | 'points'>,
  me: string,
  memberData: MemberData
) {
  // Read everything first so the local write transaction stays short.
  const [pois, media, points, plan] = await Promise.all([
    fetchAll((from, to) =>
      client.from('pois').select('*').eq('trip_id', trip.id).order('created_at').order('id').range(from, to)
    ),
    fetchAll((from, to) =>
      client.from('media').select('*').eq('trip_id', trip.id).order('taken_at').order('id').range(from, to)
    ),
    fetchAll((from, to) =>
      client
        .from('track_points')
        .select('user_id,created_at,session,ts,lat,lng,alt,accuracy,speed')
        .eq('trip_id', trip.id)
        .order('user_id')
        .order('session')
        .order('ts')
        .range(from, to)
    ),
    fetchPlan(client, trip.id),
  ]);

  const authors = [...pois, ...media, ...points].map((r) => authorOf(r.user_id, me)).filter((a): a is string => a !== null);
  await loadProfiles(client, authors, memberData.profiles);
  const ownerLocal = authorOf(trip.user_id, me);
  const othersPoints = points.filter((p) => authorOf(p.user_id, me) !== null);
  const watermark = othersPoints.reduce<string | null>((max, p) => (max === null || p.created_at > max ? p.created_at : max), null);

  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      'INSERT INTO trips (uuid, name, note, created_at, updated_at, dirty, on_server, owner_id, pulled_at, depart_at, remind_offsets) VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?, ?, ?)',
      normalizeUuid(trip.id),
      trip.name,
      trip.note ?? '',
      ms(trip.created_at),
      ms(trip.updated_at ?? trip.created_at),
      ownerLocal,
      watermark,
      trip.depart_at ? ms(trip.depart_at) : null,
      serializeOffsets(trip.remind_offsets ?? [])
    );
    const localTripId = result.lastInsertRowId;
    await insertPois(db, localTripId, pois, me);
    await insertMedia(db, localTripId, media, me);
    await insertPoints(db, localTripId, points, me);
    await applyPlanStops(db, localTripId, plan, me, 'restore');
    await writeMembers(db, localTripId, trip.id, memberData, authors);
  });

  summary.trips++;
  summary.pois += pois.length;
  summary.media += media.length;
  summary.points += points.length;
}

/** Downloads media files that exist on the server but not on this device. Returns how many were fetched. */
export async function downloadMissingFiles(db: SQLiteDatabase, client: SupabaseClient, errors: string[]): Promise<number> {
  const rows = await db.getAllAsync<Media>(
    `SELECT m.* FROM media m JOIN trips t ON t.id = m.trip_id
     WHERE m.remote_path IS NOT NULL AND t.access_lost = 0`
  );
  let downloaded = 0;
  for (const m of rows) {
    const file = new File(Paths.document, m.path);
    if (file.exists || !m.remote_path) continue;
    try {
      new Directory(Paths.document, 'media', String(m.trip_id)).create({ intermediates: true, idempotent: true });
      const { data, error } = await client.storage.from(STORAGE_BUCKET).createSignedUrl(m.remote_path, 600);
      if (error || !data) throw error ?? new Error('No download URL');
      await File.downloadFileAsync(data.signedUrl, file, { idempotent: true });
      downloaded++;
    } catch (e) {
      errors.push(`${m.path}: ${errorMessage(e)}`);
      if (isNetworkError(e)) throw e;
    }
  }
  return downloaded;
}
