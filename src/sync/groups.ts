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
