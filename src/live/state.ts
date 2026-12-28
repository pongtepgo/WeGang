// What this phone is sharing, kept in the kv table so the background location task can read it
// without React. Only one trip is shared at a time.
import { kvGet, withDb, type Notice } from '@/location/store';
import { isExpired } from './logic';

export type LiveState = {
  tripId: number;
  tripUuid: string;
  tripName: string;
  startedAt: number;
  notice: Notice;
};

const KV_STATE = 'live.state';
const KV_LAST_SENT = 'live.lastSentAt';
/** Trips (uuid) where I turned sharing off; they do not start sharing by themselves again. */
const KV_OPT_OUT = 'live.optOut';
/** Trips (uuid) whose server row still has to be deleted (sharing stopped while offline). */
const KV_PENDING_STOP = 'live.pendingStop';

function parseList(raw: string | null): string[] {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function readLiveState(): Promise<LiveState | null> {
  return withDb(async (db) => {
    const raw = await kvGet(db, KV_STATE);
    try {
      return raw ? (JSON.parse(raw) as LiveState) : null;
    } catch {
      return null;
    }
  });
}

/** The current sharing, or null. Sharing past its time limit is ended here and its server row queued for deletion. */
export async function currentLiveState(now = Date.now()): Promise<LiveState | null> {
  const state = await readLiveState();
  if (state && isExpired(state.startedAt, now)) {
    await clearLiveState();
    await addPendingStop(state.tripUuid);
    return null;
  }
  return state;
}

export async function writeLiveState(state: LiveState) {
  await withDb(async (db) => {
    await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', KV_STATE, JSON.stringify(state));
    await db.runAsync('DELETE FROM kv WHERE key = ?', KV_LAST_SENT);
  });
}

export async function clearLiveState() {
  await withDb(async (db) => {
    await db.runAsync('DELETE FROM kv WHERE key IN (?, ?)', KV_STATE, KV_LAST_SENT);
  });
}

export async function readLastSent(): Promise<number | null> {
  return withDb(async (db) => {
    const v = await kvGet(db, KV_LAST_SENT);
    return v ? Number(v) : null;
  });
}

export async function markSent(at: number) {
  await withDb(async (db) => {
    await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', KV_LAST_SENT, String(at));
  });
}

async function updateList(key: string, fn: (list: string[]) => string[]) {
  await withDb(async (db) => {
    const next = fn(parseList(await kvGet(db, key)));
    await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, JSON.stringify(next));
  });
}

export async function readOptOuts(): Promise<string[]> {
  return withDb(async (db) => parseList(await kvGet(db, KV_OPT_OUT)));
}

export async function setOptOut(tripUuid: string, optedOut: boolean) {
  await updateList(KV_OPT_OUT, (list) => {
    const rest = list.filter((u) => u !== tripUuid);
    return optedOut ? [...rest, tripUuid] : rest;
  });
}

export async function addPendingStop(tripUuid: string) {
  await updateList(KV_PENDING_STOP, (list) => (list.includes(tripUuid) ? list : [...list, tripUuid]));
}

export async function readPendingStops(): Promise<string[]> {
  return withDb(async (db) => parseList(await kvGet(db, KV_PENDING_STOP)));
}

export async function removePendingStop(tripUuid: string) {
  await updateList(KV_PENDING_STOP, (list) => list.filter((u) => u !== tripUuid));
}
