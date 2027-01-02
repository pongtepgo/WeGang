import type { SupabaseClient } from '@supabase/supabase-js';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { Trip } from '@/db/types';
import { serializeOffsets } from '@/lib/reminders';
import { ensureSyncOwner } from './engine';
import {
  applyPlanStops,
  applyPoiTypes,
  authorOf,
  errorMessage,
  fetchAll,
  fetchMembers,
  fetchPlan,
  fetchPoiTypes,
  insertMedia,
  insertPois,
  insertPoints,
  isNetworkError,
  loadProfiles,
  ms,
  normalizeUuid,
  removeVanishedOthers,
  writeMembers,
  type MemberData,
  type Row,
} from './ingest';
import { downloadMissingFiles, restoreTrip, tripsMissingLocally } from './restore';

export type PullSummary = {
  /** Shared trips downloaded for the first time (for example after joining). */
  newTrips: number;
  /** Changes received from other members in trips already on this device. */
  pois: number;
  media: number;
  points: number;
  removed: number;
  /** Plan stops added or removed in shared trips. */
  plan: number;
  /** Place types received from trip owners (added or removed). */
  types: number;
  files: number;
  /** Shared trips I can no longer open on the server. */
  lostAccess: number;
  errors: string[];
};

/** Server clocks and commit order can differ slightly; pulling a little extra is harmless (inserts are idempotent). */
const WATERMARK_OVERLAP_MS = 2 * 60 * 1000;

/**
 * Refreshes shared trips: downloads trips other people shared with me, receives other members'
 * new places, media and route points (read-only copies), and updates the member list.
 * Never uploads anything and never overwrites my own rows.
 */
export async function pullSharedTrips(
  db: SQLiteDatabase,
  client: SupabaseClient,
  userId: string,
  onStep?: (step: 'pull') => void
): Promise<PullSummary> {
  const summary: PullSummary = { newTrips: 0, pois: 0, media: 0, points: 0, removed: 0, plan: 0, types: 0, files: 0, lostAccess: 0, errors: [] };
  await ensureSyncOwner(db, userId);

  try {
    onStep?.('pull');
    const serverTrips = await fetchAll((from, to) =>
      client.from('trips').select('*').order('created_at', { ascending: true }).order('id').range(from, to)
    );
    const serverByUuid = new Map(serverTrips.map((t) => [normalizeUuid(t.id), t]));
    const memberData = await fetchMembers(client, serverTrips.map((t) => t.id as string));

    // 1. Trips others share with me that I do not have yet. My own missing trips need the explicit restore.
    const toDownload = (await tripsMissingLocally(db, serverTrips)).filter((t) => authorOf(t.user_id, userId) !== null);
    for (const trip of toDownload) {
      try {
        const counts = { trips: 0, pois: 0, media: 0, points: 0 };
        await restoreTrip(db, client, trip, counts, userId, memberData);
        summary.newTrips += counts.trips;
      } catch (e) {
        summary.errors.push(`${trip.name ?? trip.id}: ${errorMessage(e)}`);
        if (isNetworkError(e)) throw e;
      }
    }

    // 2. Trips I had lost access to that are readable again (for example I joined again with a new code):
    //    syncing resumes, and everything is pulled again because friends may have added content meanwhile.
    await db.runAsync(
      `UPDATE trips SET access_lost = 0, pulled_at = NULL
       WHERE access_lost = 1 AND owner_id IS NOT NULL AND uuid IN (${[...serverByUuid.keys()].map(() => '?').join(',') || "''"})`,
      [...serverByUuid.keys()]
    );

    // 3. Trips already on this device.
    const locals = await db.getAllAsync<Trip>('SELECT * FROM trips WHERE on_server = 1 AND access_lost = 0');
    for (const local of locals) {
      const server = serverByUuid.get(local.uuid);
      if (!server) {
        // A trip someone else owns that I can no longer read: keep the local copy, stop syncing it.
        if (local.owner_id !== null) {
          await db.runAsync('UPDATE trips SET access_lost = 1 WHERE id = ?', local.id);
          summary.lostAccess++;
        }
        continue;
      }
      const members = memberData.members.filter((m) => normalizeUuid(m.trip_id) === local.uuid);
      const shared = members.length > 1 || local.owner_id !== null;
      try {
        await refreshTrip(db, client, local, server, memberData, shared, userId, summary);
      } catch (e) {
        summary.errors.push(`${local.name}: ${errorMessage(e)}`);
        if (isNetworkError(e)) throw e;
      }
      try {
        const plan = await fetchPlan(client, server.id);
        await db.withTransactionAsync(async () => {
          summary.plan += await applyPlanStops(db, local.id, plan, userId, local.owner_id === null ? 'mine' : 'shared');
        });
      } catch (e) {
        summary.errors.push(`${local.name}: plan: ${errorMessage(e)}`);
        if (isNetworkError(e)) throw e;
      }
    }

    // 4. Place types of the owners of the trips I am in (read-only here).
    const shared = await db.getFirstAsync('SELECT 1 FROM trips WHERE owner_id IS NOT NULL AND access_lost = 0');
    try {
      const types = shared ? await fetchPoiTypes(client) : [];
      await db.withTransactionAsync(async () => {
        summary.types += await applyPoiTypes(db, types, userId, false);
      });
    } catch (e) {
      summary.errors.push(`types: ${errorMessage(e)}`);
      if (isNetworkError(e)) throw e;
    }
  } catch (e) {
    if (summary.errors.length === 0 || !isNetworkError(e)) summary.errors.push(errorMessage(e));
    return summary;
  }

  try {
    summary.files += await downloadMissingFiles(db, client, summary.errors);
  } catch (e) {
    summary.errors.push(`files: ${errorMessage(e)}`);
  }
  return summary;
}

async function refreshTrip(
  db: SQLiteDatabase,
  client: SupabaseClient,
  local: Trip,
  server: Row,
  memberData: MemberData,
  shared: boolean,
  me: string,
  summary: PullSummary
) {
  if (!shared) {
    // Nobody else is in the trip any more: keep the member list fresh, including people who left
    // but whose content is still here.
    const authors = await localAuthors(db, local.id);
    await loadProfiles(client, authors, memberData.profiles);
    await db.withTransactionAsync(async () => {
      await writeMembers(db, local.id, server.id, memberData, authors);
    });
    return;
  }

  const [poiRows, mediaRows] = await Promise.all([
    fetchAll((from, to) =>
      client.from('pois').select('*').eq('trip_id', server.id).neq('user_id', me).order('created_at').order('id').range(from, to)
    ),
    fetchAll((from, to) =>
      client.from('media').select('*').eq('trip_id', server.id).neq('user_id', me).order('taken_at').order('id').range(from, to)
    ),
  ]);

  const since = local.pulled_at ? new Date(Date.parse(local.pulled_at) - WATERMARK_OVERLAP_MS).toISOString() : null;
  const pointRows = await fetchAll((from, to) => {
    let query = client
      .from('track_points')
      .select('user_id,created_at,session,ts,lat,lng,alt,accuracy,speed')
      .eq('trip_id', server.id)
      .neq('user_id', me);
    if (since) query = query.gte('created_at', since);
    return query.order('created_at').order('user_id').order('session').order('ts').range(from, to);
  });

  // Names for everyone whose content is (or will be) stored here, including former members.
  const authors = [
    ...new Set([
      ...(await localAuthors(db, local.id)),
      ...[...poiRows, ...mediaRows, ...pointRows].map((r) => normalizeUuid(r.user_id)),
    ]),
  ];
  await loadProfiles(client, authors, memberData.profiles);
  const watermark = pointRows.reduce<string | null>((max, p) => (max === null || p.created_at > max ? p.created_at : max), local.pulled_at);

  await db.withTransactionAsync(async () => {
    summary.pois += await insertPois(db, local.id, poiRows, me);
    summary.media += await insertMedia(db, local.id, mediaRows, me);
    summary.removed += await removeVanishedOthers(db, local.id, poiRows, mediaRows);
    await insertPoints(db, local.id, pointRows, me);
    summary.points += pointRows.length;
    if (local.owner_id !== null) {
      await db.runAsync(
        'UPDATE trips SET name = ?, note = ?, depart_at = ?, remind_offsets = ? WHERE id = ?',
        server.name,
        server.note ?? '',
        server.depart_at ? ms(server.depart_at) : null,
        serializeOffsets(server.remind_offsets ?? []),
        local.id
      );
    }
    if (watermark !== local.pulled_at) await db.runAsync('UPDATE trips SET pulled_at = ? WHERE id = ?', watermark, local.id);
    await writeMembers(db, local.id, server.id, memberData, authors);
  });
}

/** Distinct members (normalized ids) who added any content stored locally for this trip. */
async function localAuthors(db: SQLiteDatabase, localTripId: number): Promise<string[]> {
  const rows = await db.getAllAsync<{ author_id: string }>(
    `SELECT DISTINCT author_id FROM (
       SELECT author_id FROM pois WHERE trip_id = ?1 AND author_id IS NOT NULL
       UNION SELECT author_id FROM media WHERE trip_id = ?1 AND author_id IS NOT NULL
       UNION SELECT author_id FROM track_points WHERE trip_id = ?1 AND author_id IS NOT NULL
     )`,
    localTripId
  );
  return rows.map((r) => r.author_id);
}
