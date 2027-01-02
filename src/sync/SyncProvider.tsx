import { useSQLiteContext } from 'expo-sqlite';
import * as Network from 'expo-network';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { reconcileLiveSharing } from '@/live/sharing';
import { useAuth } from '@/auth/AuthProvider';
import { getKv, setKv } from '@/db/repo';
import { supabase } from '@/lib/supabase';
import { getPendingCounts, runSync, type PendingCounts, type SyncSummary } from './engine';
import { pullSharedTrips, type PullSummary } from './pull';
import { restoreFromCloud, type RestoreSummary } from './restore';

type SyncValue = {
  syncing: boolean;
  step: string | null;
  lastSyncAt: number | null;
  lastSummary: SyncSummary | null;
  /** What the last pull received from other members. */
  lastPull: PullSummary | null;
  /** Increases whenever a sync or restore changed local data, so screens can reload. */
  dataVersion: number;
  pending: PendingCounts | null;
  /** Runs a sync now. Waits for a sync that is already running, then runs again so the latest changes are included. */
  syncNow: () => Promise<SyncSummary | null>;
  /** Downloads backed-up trips that are missing on this device. Returns null if nothing could run. */
  restoreNow: () => Promise<RestoreSummary | null>;
  /** Background refresh: skipped while a sync runs or if one just ran (unless immediate). For user actions use syncNow, which queues. */
  requestSync: (immediate?: boolean) => void;
  refreshPending: () => Promise<void>;
};

const SyncContext = createContext<SyncValue | null>(null);
const AUTO_MIN_INTERVAL_MS = 30_000;
const KV_LAST_SYNC = 'sync.lastAt';

export function SyncProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [syncing, setSyncing] = useState(false);
  const [step, setStep] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [lastSummary, setLastSummary] = useState<SyncSummary | null>(null);
  const [pending, setPending] = useState<PendingCounts | null>(null);
  const [lastPull, setLastPull] = useState<PullSummary | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const inflightRef = useRef<Promise<unknown> | null>(null);
  const lastAttemptRef = useRef(0);

  const refreshPending = useCallback(async () => {
    setPending(await getPendingCounts(db));
  }, [db]);

  /** Runs one sync/restore at a time; a caller that arrives while one is running waits and then runs its own. */
  const exclusive = useCallback(async <T,>(job: () => Promise<T>): Promise<T> => {
    while (inflightRef.current) await inflightRef.current.catch(() => undefined);
    const run = job();
    inflightRef.current = run;
    try {
      return await run;
    } finally {
      if (inflightRef.current === run) inflightRef.current = null;
    }
  }, []);

  const syncNow = useCallback(async (): Promise<SyncSummary | null> => {
    if (!supabase || !userId) return null;
    const client = supabase;
    return exclusive(async () => {
      lastAttemptRef.current = Date.now();
      setSyncing(true);
      const failed = (message: string): SyncSummary => ({
        deletesApplied: 0, trips: 0, pois: 0, points: 0, files: 0, mediaRows: 0, plan: 0, types: 0, skippedLarge: 0, reidentified: 0, errors: [message],
      });
      let summary: SyncSummary;
      try {
        // Pull first: it also discovers trips I lost access to, so the upload step does not try to write to them.
        const pulled: PullSummary = await pullSharedTrips(db, client, userId, setStep);
        setLastPull(pulled);
        const offline = pulled.errors.some((e) => /network request failed|failed to fetch|timed out/i.test(e));
        summary = offline
          ? { deletesApplied: 0, trips: 0, pois: 0, points: 0, files: 0, mediaRows: 0, plan: 0, types: 0, skippedLarge: 0, reidentified: 0, errors: [] }
          : await runSync(db, client, userId, setStep);
        summary.errors.push(...pulled.errors.map((e) => `pull: ${e}`));
        // Stop sharing a trip I lost or deleted; delete live positions left behind while offline.
        await reconcileLiveSharing(db, client, userId).catch((e) => console.warn('[WeGang] live reconcile failed', e));
        if (summary.errors.length === 0) {
          const now = Date.now();
          setLastSyncAt(now);
          await setKv(db, KV_LAST_SYNC, String(now));
        }
      } catch (e) {
        summary = failed(e instanceof Error ? e.message : String(e));
      } finally {
        setStep(null);
        setSyncing(false);
        setDataVersion((v) => v + 1);
        await refreshPending();
      }
      setLastSummary(summary);
      return summary;
    });
  }, [db, userId, refreshPending, exclusive]);

  const restoreNow = useCallback(async (): Promise<RestoreSummary | null> => {
    if (!supabase || !userId) return null;
    const client = supabase;
    return exclusive(async () => {
      setSyncing(true);
      try {
        return await restoreFromCloud(db, client, userId, setStep);
      } catch (e) {
        return { trips: 0, pois: 0, media: 0, points: 0, files: 0, errors: [e instanceof Error ? e.message : String(e)] };
      } finally {
        setStep(null);
        setSyncing(false);
        setDataVersion((v) => v + 1);
        await refreshPending();
      }
    });
  }, [db, userId, refreshPending, exclusive]);

  const requestSync = useCallback((immediate?: boolean) => {
    if (inflightRef.current) return;
    if (!immediate && Date.now() - lastAttemptRef.current < AUTO_MIN_INTERVAL_MS) return;
    syncNow();
  }, [syncNow]);

  // Load the last successful sync time and pending counts once.
  useEffect(() => {
    getKv(db, KV_LAST_SYNC).then((v) => v && setLastSyncAt(Number(v)));
    refreshPending();
  }, [db, refreshPending]);

  // Sync after signing in, when the app returns to the foreground, and when the network comes back.
  useEffect(() => {
    if (!userId) return;
    requestSync();
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') requestSync();
    });
    const network = Network.addNetworkStateListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) requestSync();
    });
    return () => {
      appState.remove();
      network.remove();
    };
  }, [userId, requestSync]);

  const value = useMemo<SyncValue>(
    () => ({ syncing, step, lastSyncAt, lastSummary, lastPull, dataVersion, pending, syncNow, restoreNow, requestSync, refreshPending }),
    [syncing, step, lastSyncAt, lastSummary, lastPull, dataVersion, pending, syncNow, restoreNow, requestSync, refreshPending]
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncValue {
  const ctx = useContext(SyncContext);
  if (!ctx) throw new Error('useSync must be used inside SyncProvider');
  return ctx;
}
