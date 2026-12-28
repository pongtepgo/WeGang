// Place search for the trip planner: POST /functions/v1/places-search  { query, lang, lat?, lng? }
// Signed-in users only. The Google API key lives here (secret GOOGLE_PLACES_API_KEY), never in the app.
// Every search is counted (places_usage) so the free Google quota cannot be used up by one person.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildSearchBody, cleanLang, cleanQuery, FIELD_MASK, mapPlaces, PLACES_DAY_CAP, PLACES_MONTH_CAP } from '../_shared/places.ts';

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
  const googleKey = Deno.env.get('GOOGLE_PLACES_API_KEY');
  if (!url || !serviceKey) return json(500, { error: 'not_configured' });
  if (!googleKey) return json(503, { error: 'search_not_configured' });

  // Who is asking? Ask the auth service directly (see delete-account for why).
  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return json(401, { error: 'not_authenticated' });
  const who = await fetch(`${url}/auth/v1/user`, { headers: { authorization: authHeader, apikey: serviceKey } });
  if (!who.ok) return json(401, { error: 'not_authenticated' });
  const { id: userId } = (await who.json()) as { id: string };

  let input: { query?: unknown; lang?: unknown; lat?: unknown; lng?: unknown };
  try {
    input = await req.json();
  } catch {
    return json(400, { error: 'bad_request' });
  }
  const query = cleanQuery(input.query);
  if (!query) return json(400, { error: 'bad_query' });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: allowed, error: usageErr } = await admin.rpc('bump_places_usage', {
    p_user: userId,
    p_day_cap: PLACES_DAY_CAP,
    p_month_cap: PLACES_MONTH_CAP,
  });
  if (usageErr) {
    console.error('bump_places_usage failed', usageErr.message);
    return json(500, { error: 'server_error' });
  }
  if (!allowed) return json(429, { error: 'quota' });

  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': googleKey, 'X-Goog-FieldMask': FIELD_MASK },
    body: JSON.stringify(buildSearchBody(query, cleanLang(input.lang), input)),
  });
  if (!res.ok) {
    console.error('places failed', res.status, (await res.text()).slice(0, 300));
    return json(502, { error: 'search_failed' });
  }
  return json(200, { places: mapPlaces(await res.json()) });
});
