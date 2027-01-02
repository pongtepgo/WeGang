// Emergency button rules shared by the Edge Function (Deno) and the Node tests. No imports.
export const EMERGENCY_KINDS = ['breakdown', 'accident', 'lost', 'sick', 'other'] as const;
export type EmergencyKind = (typeof EMERGENCY_KINDS)[number];
export const MESSAGE_MAX = 200;
/** At most this many alerts from one person in the window (stops a stuck button or misuse from flooding the group). */
export const RATE_LIMIT = 5;
export const RATE_WINDOW_MS = 10 * 60 * 1000;
export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_BATCH = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type EmergencyInput = { tripId: string; kind: EmergencyKind; message: string; lat: number | null; lng: number | null };

/** Checks the request body. Location is optional (no GPS fix); a half-given or out-of-range location is refused. */
export function parseEmergencyInput(body: unknown): { ok: true; value: EmergencyInput } | { ok: false; error: string } {
  if (typeof body !== 'object' || body === null) return { ok: false, error: 'bad_request' };
  const b = body as Record<string, unknown>;
  if (typeof b.tripId !== 'string' || !UUID.test(b.tripId)) return { ok: false, error: 'bad_trip' };
  if (typeof b.kind !== 'string' || !(EMERGENCY_KINDS as readonly string[]).includes(b.kind)) return { ok: false, error: 'bad_kind' };
  let message = '';
  if (b.message !== undefined && b.message !== null) {
    if (typeof b.message !== 'string') return { ok: false, error: 'bad_message' };
    message = b.message.replace(/\s+/g, ' ').trim();
    if (message.length > MESSAGE_MAX) return { ok: false, error: 'bad_message' };
  }
  const hasLat = b.lat !== undefined && b.lat !== null;
  const hasLng = b.lng !== undefined && b.lng !== null;
  let lat: number | null = null;
  let lng: number | null = null;
  if (hasLat || hasLng) {
    if (typeof b.lat !== 'number' || typeof b.lng !== 'number' || !Number.isFinite(b.lat) || !Number.isFinite(b.lng)) return { ok: false, error: 'bad_location' };
    if (Math.abs(b.lat) > 90 || Math.abs(b.lng) > 180) return { ok: false, error: 'bad_location' };
    lat = b.lat;
    lng = b.lng;
  }
  return { ok: true, value: { tripId: b.tripId.toLowerCase(), kind: b.kind as EmergencyKind, message, lat, lng } };
}

const KIND_TEXT: Record<EmergencyKind, string> = {
  breakdown: 'รถเสีย / Breakdown',
  accident: 'อุบัติเหตุ / Accident',
  lost: 'หลงทาง / Lost',
  sick: 'ไม่สบาย / Feeling ill',
  other: 'ต้องการความช่วยเหลือ / Needs help',
};
export type PushMessage = {
  to: string;
  title: string;
  body: string;
  sound: 'default';
  priority: 'high';
  channelId: 'emergency';
  ttl: number;
  data: { type: 'emergency'; alertId: string; tripId: string };
};

/** One push per registered phone. Text is bilingual because the sender does not know each friend's language. */
export function buildPushMessages(tokens: string[], ctx: { alertId: string; tripId: string; senderName: string; kind: EmergencyKind; message: string; tripName: string }): PushMessage[] {
  const name = ctx.senderName.trim() || 'WeGang';
  const body = [KIND_TEXT[ctx.kind], ctx.message].filter(Boolean).join(' · ');
  return tokens.map((to) => ({
    to,
    title: `🚨 ${name}: ขอความช่วยเหลือ / Needs help`,
    body: ctx.tripName ? `${ctx.tripName} — ${body}` : body,
    sound: 'default',
    priority: 'high',
    channelId: 'emergency',
    ttl: 3600,
    data: { type: 'emergency', alertId: ctx.alertId, tripId: ctx.tripId },
  }));
}

type Ticket = { status?: string; details?: { error?: string } };
/** Tickets come back in the order of the messages. Phones that are gone (app removed) are reported so their tokens can be deleted. */
export function classifyTickets(tokens: string[], tickets: unknown): { accepted: string[]; gone: string[]; failed: number } {
  const list = Array.isArray(tickets) ? (tickets as Ticket[]) : [];
  const accepted: string[] = [];
  const gone: string[] = [];
  let failed = 0;
  tokens.forEach((token, i) => {
    const t = list[i];
    if (t?.status === 'ok') accepted.push(token);
    else if (t?.details?.error === 'DeviceNotRegistered') gone.push(token);
    else failed++;
  });
  return { accepted, gone, failed };
}

export const chunk = <T>(items: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};
