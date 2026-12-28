// Turning live sharing on and off, and keeping it consistent with the trips on this phone.
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Location from 'expo-location';
import type { SQLiteDatabase } from 'expo-sqlite';
import { supabase } from '@/lib/supabase';
import { handleFixes, refreshLocationService, type ServiceMode } from '@/location/tracking';
import type { Notice } from '@/location/store';
import { deleteLivePosition } from './server';
import {
  addPendingStop,
  clearLiveState,
  currentLiveState,
  readPendingStops,
  removePendingStop,
  setOptOut,
  writeLiveState,
  type LiveState,
} from './state';

export type ShareTrip = { id: number; uuid: string; name: string };
export type StartShareResult = { ok: true; mode: Exclude<ServiceMode, 'off'> } | { ok: false; reason: 'foreground-denied' };

/**
 * Starts sharing my position with the members of a trip (replacing any other trip being shared).
 * `askBackground` lets the foreground-location prompt appear (a tap by the user); the automatic start never prompts.
 * Background location is asked by the screen, after the disclosure (src/lib/disclosure.ts).
 */
export async function startSharing(trip: ShareTrip, notice: Notice, askBackground: boolean): Promise<StartShareResult> {
  const fg = askBackground ? await Location.requestForegroundPermissionsAsync() : await Location.getForegroundPermissionsAsync();
  if (fg.status !== 'granted') return { ok: false, reason: 'foreground-denied' };
  const previous = await currentLiveState();
  if (previous && previous.tripUuid !== trip.uuid) await removeServerPosition(previous.tripUuid);
  const state: LiveState = {
    tripId: trip.id,
    tripUuid: trip.uuid,
    tripName: trip.name,
    startedAt: previous?.tripUuid === trip.uuid ? previous.startedAt : Date.now(),
    notice,
  };
  await setOptOut(trip.uuid, false);
  await writeLiveState(state);
  const mode = await refreshLocationService();
  // Send the first position right away instead of waiting for the first interval.
  Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
    .then((fix) => handleFixes([fix]))
    .catch(() => undefined);
  return { ok: true, mode: mode === 'background' ? 'background' : 'foreground' };
}

/** Stops sharing. `optOut` remembers the choice so this trip does not start sharing by itself again. */
export async function stopSharing({ optOut }: { optOut: boolean }) {
  const live = await currentLiveState();
  if (!live) return;
  await clearLiveState();
  if (optOut) await setOptOut(live.tripUuid, true);
  await refreshLocationService();
  await removeServerPosition(live.tripUuid);
}

/** Deletes my server row now, or queues it for the next sync when offline. */
async function removeServerPosition(tripUuid: string) {
  const userId = await currentUserId();
  if (!supabase || !userId) return;
  const { error } = await deleteLivePosition(supabase, tripUuid, userId);
  if (error) await addPendingStop(tripUuid);
}

async function currentUserId(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/**
 * After each sync: stop sharing a trip that is gone from this phone or that I lost access to,
 * and delete server rows left behind while offline.
 */
export async function reconcileLiveSharing(db: SQLiteDatabase, client: SupabaseClient, userId: string) {
  const live = await currentLiveState();
  if (live) {
    const trip = await db.getFirstAsync<{ access_lost: number }>('SELECT access_lost FROM trips WHERE uuid = ?', live.tripUuid);
    if (!trip || trip.access_lost === 1) {
      await clearLiveState();
      await refreshLocationService();
      if (!trip) await addPendingStop(live.tripUuid);
    }
  }
  for (const tripUuid of await readPendingStops()) {
    const { error } = await deleteLivePosition(client, tripUuid, userId);
    if (error) break; // still offline; try again next time
    await removePendingStop(tripUuid);
  }
}
