import type { SupabaseClient } from '@supabase/supabase-js';
import { groupSessions, simplifySession, type SharedPoint } from '../../../supabase/functions/_shared/route.ts';
import { isPlanKind, sortStops, type PlanKindName } from '../../../src/lib/plan.ts';
import { resolvePoiType } from '../../../src/lib/poi-types.ts';
import { colorAt, hex } from './people';
import type { LivePosition, Person, TripData } from './types';

const PAGE = 1000;
const SIGNED_URL_SECONDS = 60 * 60;

export class NoAccessError extends Error {}

type Row = Record<string, unknown>;

async function fetchAll(query: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>) {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

export type MyTrip = { id: string; name: string; createdAt: number; mine: boolean };

/** Trips I own or belong to (RLS returns exactly those), newest first. */
export async function listMyTrips(client: SupabaseClient, myId: string): Promise<MyTrip[]> {
  const rows = await fetchAll((from, to) =>
    client.from('trips').select('id,name,created_at,user_id').order('created_at', { ascending: false }).range(from, to)
  );
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    createdAt: Date.parse(String(r.created_at)),
    mine: hex(String(r.user_id)) === hex(myId),
  }));
}

export async function loadLive(client: SupabaseClient, tripId: string): Promise<LivePosition[]> {
  const { data, error } = await client.from('live_locations').select('user_id,lat,lng,updated_at').eq('trip_id', tripId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ by: hex(String(r.user_id)), lat: Number(r.lat), lng: Number(r.lng), updatedAt: Date.parse(String(r.updated_at)) }));
}

/** Everything in a trip for a signed-in member, read straight from the tables (RLS: members only). */
export async function loadMemberTrip(
  client: SupabaseClient,
  tripId: string,
  myId: string,
  labels: { you: string; unknown: string }
): Promise<TripData> {
  const { data: trip, error } = await client.from('trips').select('id,name,note,created_at').eq('id', tripId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!trip) throw new NoAccessError();
  const [members, pois, media, points, live, planRows] = await Promise.all([
    fetchAll((f, t) => client.from('trip_members').select('user_id,role,joined_at').eq('trip_id', tripId).range(f, t)),
    // The "type" column comes with the place-types migration; an older database still works without it.
    fetchAll((f, t) => client.from('pois').select('id,user_id,title,note,lat,lng,created_at,type').eq('trip_id', tripId).order('created_at').order('id').range(f, t)).catch(() =>
      fetchAll((f, t) => client.from('pois').select('id,user_id,title,note,lat,lng,created_at').eq('trip_id', tripId).order('created_at').order('id').range(f, t))
    ),
    fetchAll((f, t) =>
      client.from('media').select('id,user_id,kind,caption,lat,lng,taken_at,duration_ms,storage_path').eq('trip_id', tripId).not('storage_path', 'is', null).order('taken_at').order('id').range(f, t)
    ),
    fetchAll((f, t) =>
      client.from('track_points').select('user_id,session,ts,lat,lng').eq('trip_id', tripId).order('user_id').order('session').order('ts').range(f, t)
    ),
    loadLive(client, tripId).catch(() => [] as LivePosition[]),
    fetchAll((f, t) => client.from('plan_stops').select('id,kind,title,note,lat,lng,position,planned_at,done_at,done_by').eq('trip_id', tripId).order('position').order('id').range(f, t)).catch(() => [] as Row[]), // the plan table may not exist yet on an older database
  ]);

  // The owner's custom place types (people in the trip may read them).
  const ownerId = members.find((m) => m.role === 'owner')?.user_id;
  const typeQuery = (columns: string) =>
    fetchAll((f, t) => client.from('poi_types').select(columns as '*').eq('user_id', String(ownerId)).order('position').order('id').range(f, t));
  // The two names come with a later migration; an older database still works with the single name.
  const typeRows: Row[] = ownerId
    ? await typeQuery('id,name,name_th,name_en,emoji,color,position').catch(() => typeQuery('id,name,emoji,color,position')).catch(() => [] as Row[])
    : [];
  const customs = typeRows.map((r) => ({ uuid: hex(String(r.id)), name: String(r.name), nameTh: r.name_th ? String(r.name_th) : null, nameEn: r.name_en ? String(r.name_en) : null, emoji: String(r.emoji), color: String(r.color), position: Number(r.position) }));

  // People in the same order as the app: owner, members by join date, then former members.
  const rank = (role: unknown) => (role === 'owner' ? 0 : 1);
  const ordered = [...members].sort(
    (a, b) => rank(a.role) - rank(b.role) || String(a.joined_at).localeCompare(String(b.joined_at)) || hex(String(a.user_id)).localeCompare(hex(String(b.user_id)))
  );
  const ids = ordered.map((m) => hex(String(m.user_id)));
  const former = [...new Set([...pois, ...media, ...points].map((r) => hex(String(r.user_id))))].filter((id) => !ids.includes(id)).sort();
  const everyone = [...ids, ...former];
  const { data: profiles } = everyone.length
    ? await client.from('profiles').select('id,display_name,avatar_url,avatar_path').in('id', everyone)
    : { data: [] as Row[] };
  const profileOf = new Map((profiles ?? []).map((p) => [hex(String(p.id)), p]));
  // Uploaded pictures win over Google pictures; trip members may read them (short-lived signed links).
  const avatarPaths = (profiles ?? []).map((p) => p.avatar_path as string | null).filter((x): x is string => !!x);
  const signedOf = new Map<string, string>();
  if (avatarPaths.length) {
    const { data: signed } = await client.storage.from('avatars').createSignedUrls(avatarPaths, 3600);
    for (const row of signed ?? []) if (row.path && row.signedUrl) signedOf.set(row.path, row.signedUrl);
  }
  const me = hex(myId);
  const people: Person[] = everyone.map((id, i) => {
    const p = profileOf.get(id);
    return {
      key: id,
      name: id === me ? labels.you : (p?.display_name as string) || labels.unknown,
      avatarUrl: (p?.avatar_path ? signedOf.get(p.avatar_path as string) : undefined) ?? ((p?.avatar_url as string | null) || null),
      color: colorAt(i),
      member: i < ids.length,
      me: id === me,
    };
  });

  const paths = media.map((m) => String(m.storage_path));
  const urls = new Map<string, string>();
  for (let i = 0; i < paths.length; i += 100) {
    const { data } = await client.storage.from('media').createSignedUrls(paths.slice(i, i + 100), SIGNED_URL_SECONDS);
    for (const s of data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  const sharedPoints: SharedPoint[] = points.map((p) => [
    everyone.indexOf(hex(String(p.user_id))),
    Number(p.session),
    Date.parse(String(p.ts)),
    Number(p.lat),
    Number(p.lng),
  ]);
  const routes = groupSessions(sharedPoints)
    .filter((s) => s.length >= 2)
    .map((s, i) => ({
      key: `r${i}`,
      by: everyone[s[0][0]],
      points: simplifySession(s).map((p) => ({ lat: p[3], lng: p[4], at: p[2] })),
    }));

  return {
    name: String(trip.name),
    note: String(trip.note ?? ''),
    createdAt: Date.parse(String(trip.created_at)),
    people,
    places: pois.map((p) => ({
      id: String(p.id),
      title: String(p.title),
      note: String(p.note ?? ''),
      lat: Number(p.lat),
      lng: Number(p.lng),
      at: Date.parse(String(p.created_at)),
      by: hex(String(p.user_id)),
      type: resolvePoiType(p.type ? String(p.type) : null, customs),
    })),
    media: media
      .filter((m) => urls.has(String(m.storage_path)))
      .map((m) => ({
        id: String(m.id),
        kind: m.kind === 'video' ? 'video' : 'photo',
        caption: String(m.caption ?? ''),
        lat: m.lat === null ? null : Number(m.lat),
        lng: m.lng === null ? null : Number(m.lng),
        at: Date.parse(String(m.taken_at)),
        url: urls.get(String(m.storage_path))!,
        durationMs: m.duration_ms === null ? null : Number(m.duration_ms),
        by: hex(String(m.user_id)),
      })),
    routes,
    plan: sortStops(
      planRows
        .filter((r) => isPlanKind(r.kind))
        .map((r) => ({
          id: String(r.id),
          kind: r.kind as PlanKindName,
          title: String(r.title),
          note: String(r.note ?? ''),
          lat: Number(r.lat),
          lng: Number(r.lng),
          position: Number(r.position),
          plannedAt: r.planned_at ? Date.parse(String(r.planned_at)) : null,
          doneAt: r.done_at ? Date.parse(String(r.done_at)) : null,
          doneBy: r.done_by ? hex(String(r.done_by)) : null,
        }))
    ),
    live,
    urlsExpireAt: Date.now() + SIGNED_URL_SECONDS * 1000,
  };
}
