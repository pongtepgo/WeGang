// Emergency button: POST /functions/v1/send-emergency  { tripId, kind, message?, lat?, lng? }
// Signed-in members of the trip only. Saves the alert, then sends a push notification to every other member's phones.
// Not an emergency service: the app tells people to call 191 / 1669 first.
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  buildPushMessages, chunk, classifyTickets, EXPO_BATCH, EXPO_PUSH_URL, parseEmergencyInput, RATE_LIMIT, RATE_WINDOW_MS,
} from '../_shared/emergency.ts';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
};
function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
function secretKey(): string | undefined {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
    return keys.default ?? Object.values(keys)[0];
  } catch {
    return undefined;
  }
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || secretKey();
  if (!url || !serviceKey) {
    console.error('send-emergency: missing SUPABASE_URL or service key');
    return json(500, { error: 'not_configured' });
  }
  // Who is calling: verified with the auth endpoint.
  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return json(401, { error: 'not_authenticated' });
  const verify = await fetch(`${url}/auth/v1/user`, { headers: { authorization: authHeader, apikey: serviceKey } });
  if (!verify.ok) {
    console.error('send-emergency: auth check failed', verify.status);
    return json(401, { error: 'not_authenticated' });
  }
  const { id: userId } = (await verify.json()) as { id: string };
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const parsed = parseEmergencyInput(body);
  if (!parsed.ok) return json(400, { error: parsed.error });
  const input = parsed.value;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  // The sender must be a member of this trip (the owner is a member too).
  const { data: members, error: memberErr } = await admin.from('trip_members').select('user_id').eq('trip_id', input.tripId);
  if (memberErr) {
    console.error('send-emergency: members query failed', memberErr.code, memberErr.message);
    return json(500, { error: 'server_error' });
  }
  if (!members?.some((m) => m.user_id === userId)) return json(403, { error: 'not_a_member' });
  // Rate limit per sender.
  const since = new Date(Date.now() - RATE_WINDOW_MS).toISOString();
  const { count } = await admin.from('emergency_alerts').select('id', { count: 'exact', head: true }).eq('sender_id', userId).gte('created_at', since);
  if ((count ?? 0) >= RATE_LIMIT) return json(429, { error: 'too_many' });
  const others = members.map((m) => m.user_id as string).filter((id) => id !== userId);
  const { data: tokenRows } = others.length
    ? await admin.from('push_tokens').select('token, user_id').in('user_id', others)
    : { data: [] as { token: string; user_id: string }[] };
  const tokens = (tokenRows ?? []).map((r) => r.token as string);
  const withDevice = new Set((tokenRows ?? []).map((r) => r.user_id as string));
  // Save first, so the alert exists even if the push service is down (people still see it in the app).
  const { data: alert, error: insertErr } = await admin
    .from('emergency_alerts')
    .insert({
      trip_id: input.tripId, sender_id: userId, kind: input.kind, message: input.message, lat: input.lat, lng: input.lng,
      sent_to: others.filter((id) => withDevice.has(id)), no_device: others.filter((id) => !withDevice.has(id)),
    })
    .select('id')
    .single();
  if (insertErr || !alert) {
    console.error('send-emergency: insert failed', insertErr?.code, insertErr?.message, insertErr?.details);
    return json(500, { error: 'server_error' });
  }
  const [{ data: sender }, { data: trip }] = await Promise.all([
    admin.from('profiles').select('display_name').eq('id', userId).maybeSingle(),
    admin.from('trips').select('name').eq('id', input.tripId).maybeSingle(),
  ]);
  const messages = buildPushMessages(tokens, {
    alertId: alert.id as string, tripId: input.tripId, senderName: (sender?.display_name as string) ?? '',
    kind: input.kind, message: input.message, tripName: (trip?.name as string) ?? '',
  });
  let accepted = 0;
  let failed = 0;
  const gone: string[] = [];
  for (const batch of chunk(messages, EXPO_BATCH)) {
    try {
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(batch),
      });
      const payload = (await res.json()) as { data?: unknown };
      const result = classifyTickets(batch.map((m) => m.to), payload.data);
      accepted += result.accepted.length;
      failed += result.failed;
      gone.push(...result.gone);
    } catch (e) {
      console.error('send-emergency: push request failed', String(e));
      failed += batch.length;
    }
  }
  // Phones that no longer exist cannot be reached: drop their tokens.
  if (gone.length > 0) await admin.from('push_tokens').delete().in('token', gone);
  return json(200, {
    alertId: alert.id,
    members: others.length,
    sent: accepted, // accepted by the push service; it is not proof the phone showed it
    failed,
    noDevice: others.length - withDevice.size,
  });
});
