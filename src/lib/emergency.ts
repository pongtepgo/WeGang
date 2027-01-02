// Emergency button rules for the app. The server side (supabase/functions/_shared/emergency.ts) has the same kinds.
export const EMERGENCY_KINDS = ['breakdown', 'accident', 'lost', 'sick', 'other'] as const;
export type EmergencyKind = (typeof EMERGENCY_KINDS)[number];
export const MESSAGE_MAX = 200;
/** Press and hold this long to start, then this many seconds to change your mind. */
export const HOLD_MS = 2000;
export const COUNTDOWN_SECONDS = 5;
/** An alert stops showing as active in the trip after this long (it stays readable). */
export const ALERT_ACTIVE_MS = 24 * 60 * 60 * 1000;
export const EMERGENCY_NUMBERS = { police: '191', medical: '1669' } as const;

/** Local ids are 32 hex characters; the server wants dashed uuids. */
export function dashUuid(hex: string): string {
  const h = hex.replace(/-/g, '').toLowerCase();
  return h.length === 32 ? `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` : hex;
}

export type AlertRow = {
  id: string;
  trip_id: string;
  sender_id: string;
  kind: EmergencyKind;
  message: string;
  lat: number | null;
  lng: number | null;
  sent_to: string[];
  no_device: string[];
  created_at: string;
  closed_at: string | null;
};

export const isActive = (alert: Pick<AlertRow, 'created_at' | 'closed_at'>, now: number): boolean =>
  alert.closed_at === null && now - Date.parse(alert.created_at) < ALERT_ACTIVE_MS;

export type MemberStatus = 'sender' | 'acked' | 'sent' | 'no_device' | 'unknown';

/**
 * Where each member stands: the sender; someone who pressed "I saw this"; someone a push was requested for
 * (not the same as "saw it"); someone with no phone set up for alerts; someone who joined after the alert.
 */
export function memberStatuses(alert: Pick<AlertRow, 'sender_id' | 'sent_to' | 'no_device'>, memberIds: string[], ackedBy: string[]): { userId: string; status: MemberStatus }[] {
  const acked = new Set(ackedBy);
  const sent = new Set(alert.sent_to);
  const noDevice = new Set(alert.no_device);
  const rank: Record<MemberStatus, number> = { sender: 0, acked: 1, sent: 2, no_device: 3, unknown: 4 };
  return memberIds
    .map((userId) => {
      const status: MemberStatus =
        userId === alert.sender_id ? 'sender' : acked.has(userId) ? 'acked' : sent.has(userId) ? 'sent' : noDevice.has(userId) ? 'no_device' : 'unknown';
      return { userId, status };
    })
    .sort((a, b) => rank[a.status] - rank[b.status]);
}

export const mapsUrl = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

export type SendErrorKind = 'not_a_member' | 'too_many' | 'offline' | 'generic';
/** Turns what the function (or the network) returned into one of the messages shown to the person. */
export function sendErrorKind(error: unknown): SendErrorKind {
  const code = typeof error === 'object' && error !== null ? (error as { code?: string; error?: string }).code ?? (error as { error?: string }).error : undefined;
  if (code === 'not_a_member') return 'not_a_member';
  if (code === 'too_many') return 'too_many';
  if (code === 'offline') return 'offline';
  return 'generic';
}
