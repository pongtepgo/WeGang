import type { SharedPoint } from '../../../supabase/functions/_shared/route.ts';
import { isPlanKind, type PlanKindName } from '../../../src/lib/plan.ts';
import { resolvePoiType } from '../../../src/lib/poi-types.ts';
import { colorAt } from './people';
import { SUPABASE_KEY, SUPABASE_URL } from './supabase';
import type { TripData } from './types';

export class NotFoundError extends Error {}

type Response = {
  trip: { name: string; note: string; created_at: string };
  people: { n: number; name: string | null; avatar_url: string | null; member: boolean }[];
  pois: { title: string; note: string; lat: number; lng: number; created_at: string; by: number; type?: string | null }[];
  poi_types?: { key: string; name: string; name_th?: string | null; name_en?: string | null; emoji: string; color: string }[];
  media: { kind: 'photo' | 'video'; caption: string; lat: number | null; lng: number | null; taken_at: string; duration_ms: number | null; url: string; by: number }[];
  routes: SharedPoint[][];
  plan?: { kind: string; title: string; note: string; lat: number; lng: number; position: number; planned_at: string | null; done_at: string | null }[];
  show_plan?: boolean;
  show_routes: boolean;
  trim_route_ends: boolean;
  expires_in: number;
};

export type SharedTrip = TripData & { showRoutes: boolean; trimmedEnds: boolean; showPlan: boolean };

/** Loads a public share link through the "shared-trip" Edge Function. */
export async function loadSharedTrip(token: string, unknownName: string): Promise<SharedTrip> {
  if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('not_configured');
  const res = await fetch(`${SUPABASE_URL}/functions/v1/shared-trip?token=${encodeURIComponent(token)}`, {
    headers: { apikey: SUPABASE_KEY },
    // Never reuse an old answer: a revoked link must stop working on the next refresh.
    cache: 'no-store',
  });
  if (res.status === 404) throw new NotFoundError();
  if (!res.ok) throw new Error(`http_${res.status}`);
  const d = (await res.json()) as Response;
  const customs = (d.poi_types ?? []).map((c) => ({ uuid: c.key, name: c.name, nameTh: c.name_th ?? null, nameEn: c.name_en ?? null, emoji: c.emoji, color: c.color, position: 0 }));
  const key = (n: number) => String(n);
  return {
    name: d.trip.name,
    note: d.trip.note,
    createdAt: Date.parse(d.trip.created_at),
    people: d.people.map((p, i) => ({
      key: key(p.n),
      name: p.name || unknownName,
      avatarUrl: p.avatar_url,
      color: colorAt(i),
      member: p.member,
      me: false,
    })),
    places: d.pois.map((p, i) => ({ id: `p${i}`, title: p.title, note: p.note, lat: p.lat, lng: p.lng, at: Date.parse(p.created_at), by: key(p.by), type: resolvePoiType(p.type, customs) })),
    media: d.media.map((m, i) => ({
      id: `m${i}`,
      kind: m.kind,
      caption: m.caption,
      lat: m.lat,
      lng: m.lng,
      at: Date.parse(m.taken_at),
      url: m.url,
      durationMs: m.duration_ms,
      by: key(m.by),
    })),
    routes: d.routes.map((r, i) => ({
      key: `r${i}`,
      by: key(r[0][0]),
      points: r.map((p) => ({ lat: p[3], lng: p[4], at: p[2] })),
    })),
    plan: (d.plan ?? []).filter((p) => isPlanKind(p.kind)).map((p, i) => ({
      id: `s${i}`,
      kind: p.kind as PlanKindName,
      title: p.title,
      note: p.note ?? '',
      lat: p.lat,
      lng: p.lng,
      position: p.position,
      plannedAt: p.planned_at ? Date.parse(p.planned_at) : null,
      doneAt: p.done_at ? Date.parse(p.done_at) : null,
      doneBy: null,
    })),
    live: null,
    urlsExpireAt: Date.now() + d.expires_in * 1000,
    showRoutes: d.show_routes,
    trimmedEnds: d.trim_route_ends,
    showPlan: d.show_plan === true,
  };
}
