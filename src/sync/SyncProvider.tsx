import { useSQLiteContext } from 'expo-sqlite';
import * as Network from 'expo-network';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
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
  /** Runs a sync now (manual button). */
  syncNow: () => Promise<void>;
  /** Downloads backed-up trips that are missing on this device. Returns null if nothing could run. */
  restoreNow: () => Promise<RestoreSummary | null>;
  /** Asks for a sync soon; skipped if one just ran. Safe to call often. */
  requestSync: () => void;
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
  const runningRef = useRef(false);
  const lastAttemptRef = useRef(0);

  const refreshPending = useCallback(async () => {
    setPending(await getPendingCounts(db));
  }, [db]);

  const syncNow = useCallback(async () => {
    if (!supabase || !userId || runningRef.current) return;
    runningRef.current = true;
    lastAttemptRef.current = Date.now();
    setSyncing(true);
    try {
      // Pull first: it also discovers trips I lost access to, so the upload step does not try to write to them.
      const pulled: PullSummary = await pullSharedTrips(db, supabase, userId, setStep);
      setLastPull(pulled);
      const offline = pulled.errors.some((e) => /network request failed|failed to fetch|timed out/i.test(e));
      const summary = offline
        ? { deletesApplied: 0, trips: 0, pois: 0, points: 0, files: 0, mediaRows: 0, skippedLarge: 0, errors: [] as string[] }
        : await runSync(db, supabase, userId, setStep);
      summary.errors.push(...pulled.errors.map((e) => `pull: ${e}`));
      setLastSummary(summary);
      if (summary.errors.length === 0) {
        const now = Date.now();
        setLastSyncAt(now);
        await setKv(db, KV_LAST_SYNC, String(now));
      }
    } catch (e) {
      setLastSummary({
        deletesApplied: 0, trips: 0, pois: 0, points: 0, files: 0, mediaRows: 0, skippedLarge: 0,
        errors: [e instanceof Error ? e.message : String(e)],
      });
    } finally {
      runningRef.current = false;
      setStep(null);
      setSyncing(false);
      setDataVersion((v) => v + 1);
      await refreshPending();
    }
  }, [db, userId, refreshPending]);

  const restoreNow = useCallback(async (): Promise<RestoreSummary | null> => {
    if (!supabase || !userId || runningRef.current) return null;
    runningRef.current = true;
    setSyncing(true);
    try {
      return await restoreFromCloud(db, supabase, userId, setStep);
    } catch (e) {
      return { trips: 0, pois: 0, media: 0, points: 0, files: 0, errors: [e instanceof Error ? e.message : String(e)] };
    } finally {
      runningRef.current = false;
      setStep(null);
      setSyncing(false);
      setDataVersion((v) => v + 1);
      await refreshPending();
    }
  }, [db, userId, refreshPending]);

  const requestSync = useCallback(() => {
    if (Date.now() - lastAttemptRef.current < AUTO_MIN_INTERVAL_MS) return;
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
