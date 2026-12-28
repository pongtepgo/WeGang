import Constants from 'expo-constants';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SQLiteDatabase } from 'expo-sqlite';

type Options = {
  client: SupabaseClient | null;
  userId: string | null;
  /** Errors from the last sync, as shown in settings. */
  lastErrors: string[];
};

const short = (id: string | null | undefined) => (id ? id.replace(/-/g, '').slice(0, 8) : '-');

/**
 * A plain-text report for troubleshooting: local database state, what the server can see for this
 * account, and whether the two agree. It contains no names, e-mail addresses, keys or coordinates;
 * ids are shortened to 8 characters.
 */
export async function buildDiagnostics(db: SQLiteDatabase, { client, userId, lastErrors }: Options): Promise<string> {
  const lines: string[] = [];
  const add = (text: string) => lines.push(text);

  add(`WeGang diagnostics ${new Date().toISOString()}`);
  add(`app version: ${Constants.expoConfig?.version ?? '?'}  sdk: ${Constants.expoConfig?.sdkVersion ?? '?'}`);
  const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  add(`local db version: ${version?.user_version ?? '?'}`);
  add(`signed in: ${userId ? 'yes' : 'no'} (user ${short(userId)})`);

  const owner = await db.getFirstAsync<{ value: string | null }>("SELECT value FROM kv WHERE key = 'sync.userId'");
  add(`device sync owner: ${short(owner?.value)}  matches signed-in user: ${owner?.value && userId ? short(owner.value) === short(userId) : 'n/a'}`);

  const trips = await db.getAllAsync<{ id: number; uuid: string; owner_id: string | null; on_server: number; dirty: number; access_lost: number }>(
    'SELECT id, uuid, owner_id, on_server, dirty, access_lost FROM trips ORDER BY id'
  );
  add(`local trips: ${trips.length}`);
  for (const t of trips) {
    add(`  #${t.id} ${short(t.uuid)} ${t.owner_id ? 'shared-with-me' : 'mine'} on_server=${t.on_server} dirty=${t.dirty} access_lost=${t.access_lost}`);
  }
  const pending = await db.getFirstAsync<{ points: number; pois: number; media: number; files: number }>(`
    SELECT (SELECT COUNT(*) FROM track_points WHERE synced = 0 AND author_id IS NULL) AS points,
           (SELECT COUNT(*) FROM pois WHERE dirty > 0 AND author_id IS NULL) AS pois,
           (SELECT COUNT(*) FROM media WHERE dirty > 0 AND author_id IS NULL) AS media,
           (SELECT COUNT(*) FROM media WHERE remote_path IS NULL AND author_id IS NULL) AS files`);
  add(`waiting to upload: points=${pending?.points} places=${pending?.pois} media=${pending?.media} files=${pending?.files}`);
  const plan = await db.getFirstAsync<{ total: number; waiting: number; ticks: number }>(
    'SELECT COUNT(*) AS total, COALESCE(SUM(dirty > 0), 0) AS waiting, COALESCE(SUM(done_dirty = 1), 0) AS ticks FROM plan_stops'
  );
  add(`plan stops: ${plan?.total ?? 0} (waiting to upload: ${plan?.waiting ?? 0}, ticks waiting: ${plan?.ticks ?? 0})`);
  const deletes = await db.getAllAsync<{ kind: string; n: number }>('SELECT kind, COUNT(*) AS n FROM pending_deletes GROUP BY kind');
  const live = await db.getAllAsync<{ key: string; value: string | null }>("SELECT key, value FROM kv WHERE key LIKE 'live.%' OR key = 'location.service'");
  const liveState = live.find((r) => r.key === 'live.state')?.value;
  let liveLine = 'off';
  try {
    if (liveState) {
      const st = JSON.parse(liveState) as { tripUuid: string; startedAt: number };
      liveLine = `trip ${short(st.tripUuid)} since ${new Date(st.startedAt).toISOString()}`;
    }
  } catch {
    liveLine = 'unreadable';
  }
  const sent = live.find((r) => r.key === 'live.lastSentAt')?.value;
  add(`live sharing: ${liveLine}  last sent: ${sent ? new Date(Number(sent)).toISOString() : '-'}  service: ${live.find((r) => r.key === 'location.service')?.value ?? '-'}`);
  add(`live pending server deletes: ${live.find((r) => r.key === 'live.pendingStop')?.value ?? '[]'}`);
  add(`pending server deletes: ${deletes.length ? deletes.map((d) => `${d.kind}=${d.n}`).join(' ') : 'none'}`);

  if (!client || !userId) {
    add('server: not checked (not configured or not signed in)');
  } else {
    const ids = await client.from('trips').select('id').limit(500);
    if (ids.error) {
      add(`server trips: ERROR ${ids.error.message}`);
    } else {
      const serverIds = new Set((ids.data ?? []).map((r) => String(r.id).replace(/-/g, '')));
      add(`server trips visible to me: ${serverIds.size}`);
      for (const t of trips) {
        if (t.on_server === 1 && !t.owner_id && !serverIds.has(t.uuid)) add(`  MISSING ON SERVER: #${t.id} ${short(t.uuid)} (marked as uploaded locally)`);
        if (t.on_server === 0 && !t.owner_id && serverIds.has(t.uuid)) add(`  ON SERVER but not marked locally: #${t.id} ${short(t.uuid)}`);
      }
    }
    for (const table of ['trip_members', 'profiles', 'trip_invites'] as const) {
      const r = await client.from(table).select('*', { count: 'exact', head: true });
      add(`server ${table}: ${r.error ? `ERROR ${r.error.message}` : `${r.count} row(s) visible`}`);
    }
    const mine = await client.from('trip_members').select('trip_id,role');
    if (!mine.error) {
      const owned = (mine.data ?? []).filter((m) => m.role === 'owner').length;
      add(`server memberships: ${mine.data?.length ?? 0} (owner of ${owned})`);
    }
  }

  add(`last sync errors: ${lastErrors.length ? '' : 'none'}`);
  for (const e of lastErrors.slice(0, 5)) add(`  ${e.slice(0, 200)}`);
  return lines.join('\n');
}
