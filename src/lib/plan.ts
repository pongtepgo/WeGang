// Rules for the trip plan. No native imports, so the same file runs in the app, the web viewer and the Node tests.

export const PLAN_KINDS = ['start', 'meetup', 'poi', 'rest', 'fuel', 'destination', 'other'] as const;
export type PlanKindName = (typeof PLAN_KINDS)[number];

/** Symbol and colour for each kind of stop (same on the phone and on the web). */
export const PLAN_KIND_STYLE: Record<PlanKindName, { emoji: string; color: string }> = {
  start: { emoji: '🚩', color: '#2f9e44' },
  meetup: { emoji: '🤝', color: '#ae3ec9' },
  poi: { emoji: '📍', color: '#e8590c' },
  rest: { emoji: '🛏️', color: '#0c8599' },
  fuel: { emoji: '⛽', color: '#e67700' },
  destination: { emoji: '🏁', color: '#d6336c' },
  other: { emoji: '⭐', color: '#5f3dc4' },
};

/** The app lets a plan hold this many stops (the server allows 100). */
export const MAX_PLAN_STOPS = 60;
export const MAX_TITLE = 120;
export const MAX_NOTE = 1000;

export const isPlanKind = (k: unknown): k is PlanKindName => typeof k === 'string' && (PLAN_KINDS as readonly string[]).includes(k);

export type StopLike = { position: number; done_at?: number | null };

/** Stops in plan order (a copy). */
export const sortStops = <T extends StopLike>(stops: readonly T[]): T[] => [...stops].sort((a, b) => a.position - b.position);

export const nextPosition = (stops: readonly StopLike[]): number => (stops.length === 0 ? 0 : Math.max(...stops.map((s) => s.position)) + 1);

/**
 * Swaps a stop with its neighbour in the given direction (-1 = earlier, +1 = later).
 * Returns the two stops with their new positions, or null at the ends of the list.
 */
export function swapPositions<T extends StopLike & { id: number }>(stops: readonly T[], id: number, dir: -1 | 1): { id: number; position: number }[] | null {
  const sorted = sortStops(stops);
  const i = sorted.findIndex((s) => s.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= sorted.length) return null;
  return [
    { id: sorted[i].id, position: sorted[j].position },
    { id: sorted[j].id, position: sorted[i].position },
  ];
}

/** After deleting stops, positions are packed to 0..n-1 again. Returns only the stops whose position changes. */
export function repack<T extends StopLike & { id: number }>(stops: readonly T[]): { id: number; position: number }[] {
  return sortStops(stops)
    .map((s, i) => ({ id: s.id, position: i, was: s.position }))
    .filter((s) => s.position !== s.was)
    .map(({ id, position }) => ({ id, position }));
}

export const planProgress = (stops: readonly StopLike[]) => ({ total: stops.length, done: stops.filter((s) => s.done_at != null).length });

/** The first stop that is not ticked yet, in plan order. */
export function nextStop<T extends StopLike>(stops: readonly T[]): T | null {
  return sortStops(stops).find((s) => s.done_at == null) ?? null;
}

function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Straight-line length of the plan, stop to stop, in metres. Not a road distance. */
export function plannedDistance(stops: readonly (StopLike & { lat: number; lng: number })[]): number {
  const s = sortStops(stops);
  let total = 0;
  for (let i = 1; i < s.length; i++) total += haversine(s[i - 1].lat, s[i - 1].lng, s[i].lat, s[i].lng);
  return total;
}

/** Opens Google Maps (or the browser) with directions to a stop; no API key and no cost. */
export const directionsUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}&travelmode=driving`;

/** Checks the fields of a stop before saving. Returns an error key or null. */
export function validateStop(input: { title: string; kind: unknown; lat: unknown; lng: unknown }): 'title' | 'kind' | 'location' | null {
  const title = input.title.trim();
  if (title.length < 1 || title.length > MAX_TITLE) return 'title';
  if (!isPlanKind(input.kind)) return 'kind';
  const { lat, lng } = input;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return 'location';
  return null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Local midnight of the day containing `ms`. */
export function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Days offered in the date picker: a couple of days back, then a year ahead. */
export function dayOptions(now: number, back = 2, ahead = 365): number[] {
  const today = new Date(startOfDay(now));
  return Array.from({ length: back + ahead + 1 }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - back + i).getTime());
}

/** A day (any time of it), an hour and a minute -> a timestamp in the phone's time zone. */
export function combineDateTime(day: number, hour: number, minute: number): number {
  const d = new Date(day);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute).getTime();
}

export const MINUTE_STEP = 5;
/** Rounds to the picker's minute step so the selected value is always one of the choices. */
export const roundToStep = (ms: number): number => Math.round(ms / (MINUTE_STEP * 60_000)) * MINUTE_STEP * 60_000;
export { DAY_MS };
