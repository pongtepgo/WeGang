import * as Location from 'expo-location';
import { QUALITY_PRESETS, type QualityPreset } from './presets';
import { appendLocations, beginRecording, endRecording, readActiveRecording, type ActiveRecording } from './store';
import { TRACKING_TASK } from './task';

export type StartResult =
  | { ok: true; mode: 'background' | 'foreground' }
  | { ok: false; reason: 'foreground-denied' };

let foregroundSubscription: Location.LocationSubscription | null = null;

export async function startRecording(
  tripId: number,
  preset: QualityPreset,
  notification: { title: string; body: string }
): Promise<StartResult> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return { ok: false, reason: 'foreground-denied' };
  const bg = await Location.requestBackgroundPermissionsAsync();

  const options = QUALITY_PRESETS[preset];
  await beginRecording(tripId);
  try {
    if (bg.status === 'granted') {
      await Location.startLocationUpdatesAsync(TRACKING_TASK, {
        accuracy: options.accuracy,
        timeInterval: options.timeInterval,
        distanceInterval: options.distanceInterval,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        activityType: Location.ActivityType.Other,
        foregroundService: {
          notificationTitle: notification.title,
          notificationBody: notification.body,
          notificationColor: '#2f6fdb',
          killServiceOnDestroy: false,
        },
      });
    } else {
      foregroundSubscription = await Location.watchPositionAsync(
        {
          accuracy: options.accuracy,
          timeInterval: options.timeInterval,
          distanceInterval: options.distanceInterval,
        },
        (loc) => {
          appendLocations([loc]).catch((e) => console.warn('[WeGang] failed to store location', e));
        }
      );
    }
  } catch (e) {
    await endRecording();
    throw e;
  }

  // Draw the first point right away instead of waiting for the first interval.
  try {
    const first = await Location.getCurrentPositionAsync({ accuracy: options.accuracy });
    await appendLocations([first]);
  } catch {
    // The watcher will deliver the first point shortly.
  }
  return { ok: true, mode: bg.status === 'granted' ? 'background' : 'foreground' };
}

export async function stopRecording() {
  if (await Location.hasStartedLocationUpdatesAsync(TRACKING_TASK)) {
    await Location.stopLocationUpdatesAsync(TRACKING_TASK);
  }
  foregroundSubscription?.remove();
  foregroundSubscription = null;
  await endRecording();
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
