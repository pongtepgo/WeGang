import type { SupabaseClient } from '@supabase/supabase-js';
import type { Fix } from './logic';

export type LivePosition = {
  userId: string; // 32-hex, like the ids stored locally
  lat: number;
  lng: number;
  accuracy: number | null;
  updatedAt: number;
};

const hex = (id: string) => id.replace(/-/g, '').toLowerCase();

/** Writes my latest position for a trip (one row per person per trip, overwritten each time). */
export async function upsertLivePosition(client: SupabaseClient, tripUuid: string, fix: Fix) {
  const { latitude, longitude, accuracy, heading, speed } = fix.coords;
  return client.from('live_locations').upsert(
    [{ trip_id: tripUuid, lat: latitude, lng: longitude, accuracy, heading, speed }],
    { onConflict: 'trip_id,user_id' }
  );
}

/** Removes my position from a trip (sharing turned off). Removing a row that is already gone is fine. */
export async function deleteLivePosition(client: SupabaseClient, tripUuid: string, userId: string) {
  return client.from('live_locations').delete().eq('trip_id', tripUuid).eq('user_id', userId);
}

/** Everyone's latest position in a trip that I can see (RLS: members only). */
export async function fetchLivePositions(client: SupabaseClient, tripUuid: string): Promise<LivePosition[]> {
  const { data, error } = await client
    .from('live_locations')
    .select('user_id,lat,lng,accuracy,updated_at')
    .eq('trip_id', tripUuid);
  if (error) throw error;
  return (data ?? []).map((r) => ({
    userId: hex(String(r.user_id)),
    lat: Number(r.lat),
    lng: Number(r.lng),
    accuracy: r.accuracy === null ? null : Number(r.accuracy),
    updatedAt: Date.parse(String(r.updated_at)),
  }));
}

export function isPermissionError(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === '42501' || /row-level security/i.test(error.message ?? ''));
}
