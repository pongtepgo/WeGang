// Sends my position for the shared trip, at most every 30 s. Called for every location fix,
// including from the background task, so it must not depend on React.
import type * as Location from 'expo-location';
import { supabase } from '@/lib/supabase';
import { pickFix, shouldSend } from './logic';
import { isPermissionError, upsertLivePosition } from './server';
import { clearLiveState, currentLiveState, markSent, readLastSent, readLiveState } from './state';

export type SendResult = 'idle' | 'skipped' | 'sent' | 'failed' | 'stopped';

let inFlight = false;

export async function sendLiveIfDue(locations: Location.LocationObject[], now = Date.now()): Promise<SendResult> {
  const before = await readLiveState();
  const live = await currentLiveState(now);
  if (!live) return before ? 'stopped' : 'idle'; // ended by the 12-hour limit just now
  if (inFlight || !shouldSend(await readLastSent(), now)) return 'skipped';
  const fix = pickFix(locations);
  if (!fix || !supabase) return 'skipped';
  inFlight = true;
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      // Signed out: nobody to share as.
      await clearLiveState();
      return 'stopped';
    }
    const { error } = await upsertLivePosition(supabase, live.tripUuid, fix);
    if (error) {
      if (isPermissionError(error)) {
        // No longer a member of the trip (removed, left or trip deleted): stop sharing it.
        await clearLiveState();
        return 'stopped';
      }
      return 'failed'; // offline and similar: try again with the next fix
    }
    await markSent(now);
    return 'sent';
  } finally {
    inFlight = false;
  }
}

