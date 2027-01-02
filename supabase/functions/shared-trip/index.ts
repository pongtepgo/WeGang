// Public, read-only data for a share link: GET /functions/v1/shared-trip?token=<64 hex>
// Deployed with --no-verify-jwt because viewers are not signed in. The token is the only key;
// the database function decides what is visible, and photos/videos get URLs that expire.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { publicRoutes, type SharedPoint } from '../_shared/route.ts';

const SIGNED_URL_SECONDS = 60 * 60;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

type SharedMedia = { kind: string; caption: string; lat: number | null; lng: number | null; taken_at: string; duration_ms: number | null; path: string; by: number };

/** Newer projects expose secret keys as JSON in SUPABASE_SECRET_KEYS instead of the legacy service role key. */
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
  if (req.method !== 'GET') return json(405, { error: 'method_not_allowed' });
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!/^[0-9a-f]{64}$/.test(token)) return json(404, { error: 'not_found' });

  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || secretKey();
  if (!url || !key) return json(500, { error: 'not_configured' });
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data, error } = await admin.rpc('get_shared_trip', { p_token: token });
  if (error) {
    console.error('get_shared_trip failed', error.message);
    return json(500, { error: 'server_error' });
  }
  if (!data) return json(404, { error: 'not_found' });

  const media = (data.media ?? []) as SharedMedia[];
  const urls = new Map<string, string>();
  if (media.length > 0) {
    const signed = await admin.storage.from('media').createSignedUrls(media.map((m) => m.path), SIGNED_URL_SECONDS);
    if (signed.error) console.error('signing failed', signed.error.message);
    for (const s of signed.data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  return json(200, {
    trip: data.trip,
    people: data.people,
    pois: data.pois,
    poi_types: data.poi_types ?? [],
    media: media
      .filter((m) => urls.has(m.path))
      .map(({ path, ...m }) => ({ ...m, url: urls.get(path) })),
    routes: data.show_routes ? publicRoutes((data.points ?? []) as SharedPoint[], data.trim_route_ends) : [],
    show_routes: data.show_routes,
    show_plan: data.show_plan === true,
    plan: data.show_plan === true ? (data.plan ?? []) : [],
    trim_route_ends: data.trim_route_ends,
    expires_in: SIGNED_URL_SECONDS,
  });
});
