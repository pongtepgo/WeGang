import type { SupabaseClient } from '@supabase/supabase-js';
import { Directory, File, Paths } from 'expo-file-system';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { Media } from '@/db/types';
import { STORAGE_BUCKET } from '@/lib/supabase';
import { ensureSyncOwner } from './engine';

export type RestoreSummary = {
  trips: number;
  pois: number;
  media: number;
  points: number;
  files: number;
  errors: string[];
};

// Supabase returns at most 1000 rows per request, so everything is read in pages.
const PAGE = 1000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

/** Server uuids come back dashed; local uuids are 32 hex characters. */
const normalizeUuid = (id: string) => id.replace(/-/g, '').toLowerCase();

function errorMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return String(e);
}

function isNetworkError(e: unknown): boolean {
  return /network request failed|failed to fetch|network error|timed out/i.test(errorMessage(e));
}

async function fetchAll(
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

const ms = (iso: string) => Date.parse(iso);

/**
 * Brings back trips that are backed up on the server but missing on this device
 * (for example after reinstalling the app). Existing local trips are never touched.
 * Safe to run repeatedly: each trip is inserted in one transaction, and missing media files
 * are downloaded in a separate pass that can resume.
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

    const localUuids = new Set(
      (await db.getAllAsync<{ uuid: string }>('SELECT uuid FROM trips')).map((r) => r.uuid)
    );
    // Trips the user deleted on this device whose server delete is still pending must not come back.
    const pendingTripDeletes = new Set(
      (await db.getAllAsync<{ uuid: string }>("SELECT uuid FROM pending_deletes WHERE kind = 'trip'")).map((r) => r.uuid)
    );

    for (const trip of serverTrips) {
      const uuid = normalizeUuid(trip.id);
      if (localUuids.has(uuid) || pendingTripDeletes.has(uuid)) continue;
      try {
        await restoreTrip(db, client, trip, uuid, summary);
      } catch (e) {
        summary.errors.push(`${trip.name ?? uuid}: ${errorMessage(e)}`);
        if (isNetworkError(e)) throw e;
      }
    }
  } catch (e) {
    if (summary.errors.length === 0 || !isNetworkError(e)) summary.errors.push(errorMessage(e));
    return summary;
  }

  try {
    onStep?.('restore-files');
    await downloadMissingFiles(db, client, summary);
  } catch (e) {
    summary.errors.push(`files: ${errorMessage(e)}`);
  }
  return summary;
}

async function restoreTrip(db: SQLiteDatabase, client: SupabaseClient, trip: Row, uuid: string, summary: RestoreSummary) {
  // Read everything first so the local write transaction stays short.
  const [pois, media, points] = await Promise.all([
    fetchAll((from, to) =>
      client.from('pois').select('*').eq('trip_id', trip.id).order('created_at').order('id').range(from, to)
    ),
    fetchAll((from, to) =>
      client.from('media').select('*').eq('trip_id', trip.id).order('taken_at').order('id').range(from, to)
    ),
    fetchAll((from, to) =>
      client
        .from('track_points')
        .select('session,ts,lat,lng,alt,accuracy,speed')
        .eq('trip_id', trip.id)
        .order('session')
        .order('ts')
        .range(from, to)
    ),
  ]);

  await db.withTransactionAsync(async () => {
    const created = ms(trip.created_at);
    const tripResult = await db.runAsync(
      'INSERT INTO trips (uuid, name, note, created_at, updated_at, dirty, on_server) VALUES (?, ?, ?, ?, ?, 0, 1)',
      uuid,
      trip.name,
      trip.note ?? '',
      created,
      ms(trip.updated_at ?? trip.created_at)
    );
    const localTripId = tripResult.lastInsertRowId;

    for (const p of pois) {
      await db.runAsync(
        'INSERT INTO pois (uuid, trip_id, title, note, lat, lng, created_at, dirty, on_server) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1)',
        normalizeUuid(p.id),
        localTripId,
        p.title,
        p.note ?? '',
        p.lat,
        p.lng,
        ms(p.created_at)
      );
    }

    for (const m of media) {
      const mediaUuid = normalizeUuid(m.id);
      const remotePath: string | null = m.storage_path ?? null;
      const ext = remotePath && remotePath.includes('.') ? remotePath.slice(remotePath.lastIndexOf('.')) : m.kind === 'photo' ? '.jpg' : '.mp4';
      await db.runAsync(
        `INSERT INTO media (uuid, trip_id, kind, path, lat, lng, taken_at, caption, duration_ms, remote_path, dirty, on_server)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1)`,
        mediaUuid,
        localTripId,
        m.kind,
        `media/${localTripId}/${mediaUuid}${ext}`,
        m.lat,
        m.lng,
        ms(m.taken_at),
        m.caption ?? '',
        m.duration_ms,
        remotePath
      );
    }

    if (points.length > 0) {
      const insert = await db.prepareAsync(
        'INSERT INTO track_points (trip_id, session, lat, lng, alt, accuracy, speed, ts, synced) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)'
      );
      try {
        for (const p of points) {
          await insert.executeAsync([localTripId, p.session, p.lat, p.lng, p.alt, p.accuracy, p.speed, ms(p.ts)]);
        }
      } finally {
        await insert.finalizeAsync();
      }
    }
  });

  summary.trips++;
  summary.pois += pois.length;
  summary.media += media.length;
  summary.points += points.length;
}

async function downloadMissingFiles(db: SQLiteDatabase, client: SupabaseClient, summary: RestoreSummary) {
  const rows = await db.getAllAsync<Media>('SELECT * FROM media WHERE remote_path IS NOT NULL');
  for (const m of rows) {
    const file = new File(Paths.document, m.path);
    if (file.exists || !m.remote_path) continue;
    try {
      new Directory(Paths.document, 'media', String(m.trip_id)).create({ intermediates: true, idempotent: true });
      const { data, error } = await client.storage.from(STORAGE_BUCKET).createSignedUrl(m.remote_path, 600);
      if (error || !data) throw error ?? new Error('No download URL');
      await File.downloadFileAsync(data.signedUrl, file, { idempotent: true });
      summary.files++;
    } catch (e) {
      summary.errors.push(`${m.path}: ${errorMessage(e)}`);
      if (isNetworkError(e)) throw e;
    }
  }
}
