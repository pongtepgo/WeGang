import type { SupabaseClient } from '@supabase/supabase-js';

/** Errors the server functions can return, mapped to something the UI can translate. */
export type GroupError = 'invalid_invite' | 'forbidden' | 'owner_cannot_leave' | 'not_authenticated' | 'network' | 'unknown';

export class GroupFailure extends Error {
  readonly kind: GroupError;

  constructor(kind: GroupError, message?: string) {
    super(message ?? kind);
    this.kind = kind;
  }
}

function toFailure(error: { message?: string } | null): GroupFailure {
  const message = error?.message ?? '';
  for (const kind of ['invalid_invite', 'forbidden', 'owner_cannot_leave', 'not_authenticated'] as const) {
    if (message.includes(kind)) return new GroupFailure(kind, message);
  }
  if (/network request failed|failed to fetch|timed out/i.test(message)) return new GroupFailure('network', message);
  return new GroupFailure('unknown', message);
}

export type Invite = {
  id: string;
  code: string;
  expires_at: string;
  max_uses: number;
  uses: number;
  revoked_at: string | null;
};

/** Creates an invite code for a trip I own. Codes expire after `ttlDays` and can be used `maxUses` times. */
export async function createInvite(client: SupabaseClient, tripUuid: string, ttlDays = 7, maxUses = 10): Promise<string> {
  const { data, error } = await client.rpc('create_trip_invite', { p_trip: tripUuid, p_ttl_days: ttlDays, p_max_uses: maxUses });
  if (error || typeof data !== 'string') throw toFailure(error);
  return data;
}

export async function listInvites(client: SupabaseClient, tripUuid: string): Promise<Invite[]> {
  const { data, error } = await client
    .from('trip_invites')
    .select('id,code,expires_at,max_uses,uses,revoked_at')
    .eq('trip_id', tripUuid)
    .order('created_at', { ascending: false });
  if (error) throw toFailure(error);
  return (data ?? []) as Invite[];
}

export async function revokeInvite(client: SupabaseClient, inviteId: string): Promise<void> {
  const { error } = await client.rpc('revoke_trip_invite', { p_invite: inviteId });
  if (error) throw toFailure(error);
}

/** Joins the trip behind an invite code. Returns the trip's server id. */
export async function joinTrip(client: SupabaseClient, code: string): Promise<string> {
  const { data, error } = await client.rpc('join_trip', { p_code: code });
  if (error || typeof data !== 'string') throw toFailure(error);
  return data;
}

export async function removeMember(client: SupabaseClient, tripUuid: string, userId: string): Promise<void> {
  const { error } = await client.rpc('remove_trip_member', { p_trip: tripUuid, p_user: userId });
  if (error) throw toFailure(error);
}

/** Formats a stored 10-character code for display: ABCDE-FGHJK. */
export function formatInviteCode(code: string): string {
  const clean = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return clean.length === 10 ? `${clean.slice(0, 5)}-${clean.slice(5)}` : clean;
}

// ─── public web links (Phase 5) ─────────────────────────────────────────────

export type ShareLink = { token: string; show_routes: boolean; trim_route_ends: boolean; show_plan: boolean; created_at: string };

/** The trip's public link, if any (only the owner can read it). */
export async function getShareLink(client: SupabaseClient, tripUuid: string): Promise<ShareLink | null> {
  const { data, error } = await client
    .from('trip_share_links')
    .select('token,show_routes,trim_route_ends,show_plan,created_at')
    .eq('trip_id', tripUuid)
    .maybeSingle();
  if (error) throw toFailure(error);
  return (data as ShareLink | null) ?? null;
}

/** Creates the trip's public link, replacing any previous one (the old URL stops working). */
export async function createShareLink(
  client: SupabaseClient,
  tripUuid: string,
  showRoutes: boolean,
  trimRouteEnds: boolean,
  showPlan = false
): Promise<string> {
  const { data, error } = await client.rpc('create_share_link', {
    p_trip: tripUuid,
    p_show_routes: showRoutes,
    p_trim_route_ends: trimRouteEnds,
    p_show_plan: showPlan,
  });
  if (error || typeof data !== 'string') throw toFailure(error);
  return data;
}

export async function revokeShareLink(client: SupabaseClient, tripUuid: string): Promise<void> {
  const { error } = await client.rpc('revoke_share_link', { p_trip: tripUuid });
  if (error) throw toFailure(error);
}

const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL ?? '').replace(/\/+$/, '');
/** Null until EXPO_PUBLIC_WEB_URL is set. */
export const shareUrl = (token: string) => (WEB_URL ? `${WEB_URL}/s/${token}` : null);
export const memberWebUrl = (tripUuid: string) => (WEB_URL ? `${WEB_URL}/trip/${tripUuid}` : null);
