import * as Location from 'expo-location';
import { LIVE_INTERVAL_MS } from '@/live/logic';
import { sendLiveIfDue } from '@/live/send';
import { currentLiveState } from '@/live/state';
import { QUALITY_PRESETS, TRACKING_TASK, type QualityPreset } from './presets';
import {
  appendLocations,
  beginRecording,
  endRecording,
  kvGet,
  readActiveRecording,
  readRecordingOptions,
  withDb,
  type ActiveRecording,
  type Notice,
} from './store';

export type StartResult =
  | { ok: true; mode: 'background' | 'foreground' }
  | { ok: false; reason: 'foreground-denied' };
export type ServiceMode = 'background' | 'foreground' | 'off';

/** Options the running service was started with, so repeated refreshes do not restart it needlessly. */
const KV_SERVICE = 'location.service';
const SHARE_OPTIONS = { accuracy: Location.Accuracy.Balanced, timeInterval: LIVE_INTERVAL_MS, distanceInterval: 0 };

let foregroundSubscription: Location.LocationSubscription | null = null;
let foregroundKey: string | null = null;
let refreshing: Promise<ServiceMode> | null = null;

/** Every location fix (background task or foreground watcher) goes through here. */
export async function handleFixes(locations: Location.LocationObject[]) {
  try {
    await appendLocations(locations);
  } catch (e) {
    console.warn('[WeGang] failed to store locations', e);
  }
  try {
    const result = await sendLiveIfDue(locations);
    if (result === 'stopped') await refreshLocationService();
  } catch (e) {
    console.warn('[WeGang] live location failed', e);
  }
}

/**
 * Starts, restarts or stops the location service so it matches what is needed now:
 * recording (its quality preset, with live sharing on top if on) > sharing only (every 30 s) > off.
 */
export function refreshLocationService(): Promise<ServiceMode> {
  // Serialize: the task, screens and sync can all ask at nearly the same time.
  const next = (refreshing ?? Promise.resolve<ServiceMode>('off')).catch(() => 'off' as const).then(applyService);
  refreshing = next;
  return next;
}

async function applyService(): Promise<ServiceMode> {
  const recording = await readActiveRecording();
  const recordingOptions = recording ? await readRecordingOptions() : null;
  const live = await currentLiveState();
  let wanted: { key: string; options: { accuracy: Location.Accuracy; timeInterval: number; distanceInterval: number }; notice: Notice } | null = null;
  if (recording) {
    const preset: QualityPreset = recordingOptions?.preset ?? 'balanced';
    wanted = {
      key: `record:${preset}`,
      options: QUALITY_PRESETS[preset],
      notice: recordingOptions?.notice ?? { title: 'WeGang', body: '' },
    };
  } else if (live) {
    wanted = { key: `share:${live.tripUuid}`, options: SHARE_OPTIONS, notice: live.notice };
  }

  const running = await Location.hasStartedLocationUpdatesAsync(TRACKING_TASK);
  if (!wanted) {
    if (running) await Location.stopLocationUpdatesAsync(TRACKING_TASK);
    stopForegroundWatch();
    await setServiceKey(null);
    return 'off';
  }

  const bg = await Location.getBackgroundPermissionsAsync();
  if (bg.status === 'granted') {
    stopForegroundWatch();
    if (running && (await getServiceKey()) === wanted.key) return 'background';
    if (running) await Location.stopLocationUpdatesAsync(TRACKING_TASK);
    await Location.startLocationUpdatesAsync(TRACKING_TASK, {
      ...wanted.options,
      pausesUpdatesAutomatically: false,
      showsBackgroundLocationIndicator: true,
      activityType: Location.ActivityType.Other,
      foregroundService: {
        notificationTitle: wanted.notice.title,
        notificationBody: wanted.notice.body,
        notificationColor: '#2f6fdb',
        killServiceOnDestroy: false,
      },
    });
    await setServiceKey(wanted.key);
    return 'background';
  }

  // No background permission: follow the location only while the app is open.
  if (running) await Location.stopLocationUpdatesAsync(TRACKING_TASK);
  await setServiceKey(null);
  if (foregroundSubscription && foregroundKey === wanted.key) return 'foreground';
  stopForegroundWatch();
  foregroundSubscription = await Location.watchPositionAsync(wanted.options, (loc) => {
    handleFixes([loc]);
  });
  foregroundKey = wanted.key;
  return 'foreground';
}

function stopForegroundWatch() {
  foregroundSubscription?.remove();
  foregroundSubscription = null;
  foregroundKey = null;
}

async function getServiceKey() {
  return withDb((db) => kvGet(db, KV_SERVICE));
}

async function setServiceKey(key: string | null) {
  await withDb(async (db) => {
    if (key === null) await db.runAsync('DELETE FROM kv WHERE key = ?', KV_SERVICE);
    else await db.runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', KV_SERVICE, key);
  });
}

export async function startRecording(tripId: number, preset: QualityPreset, notification: Notice): Promise<StartResult> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return { ok: false, reason: 'foreground-denied' };
  // Background permission is asked by the screen, after the disclosure (src/lib/disclosure.ts).
  await beginRecording(tripId, { preset, notice: notification });
  let mode: ServiceMode;
  try {
    mode = await refreshLocationService();
  } catch (e) {
    await endRecording();
    await refreshLocationService().catch(() => undefined);
    throw e;
  }
  // Draw the first point right away instead of waiting for the first interval.
  try {
    const first = await Location.getCurrentPositionAsync({ accuracy: QUALITY_PRESETS[preset].accuracy });
    await handleFixes([first]);
  } catch {
    // The service will deliver the first point shortly.
  }
  return { ok: true, mode: mode === 'background' ? 'background' : 'foreground' };
}

export async function stopRecording() {
  await endRecording();
  // Keeps running at the sharing interval if live sharing is still on.
  await refreshLocationService();
}

/**
 * Returns the trip being recorded, or null. Clears a stale marker if the app was killed
 * while recording in foreground-only mode and nothing is actually running anymore.
 */
export async function getRecordingState(): Promise<ActiveRecording | null> {
  const active = await readActiveRecording();
  if (!active) return null;
  const running = (await Location.hasStartedLocationUpdatesAsync(TRACKING_TASK)) || foregroundSubscription !== null;
  if (!running) {
    await endRecording();
    return null;
  }
  return active;
}

/** At app start: drop a stale recording marker, then bring the service back if sharing is still on. */
export async function resumeLocationService() {
  try {
    await getRecordingState();
    await refreshLocationService();
  } catch (e) {
    console.warn('[WeGang] could not resume location service', e);
  }
}
