// Route processing for public share links. Plain TypeScript with no imports, so the Edge Function
// (Deno) and the Node tests use the same code.

/** [person number, session, timestamp ms, lat, lng] as returned by get_shared_trip() */
export type SharedPoint = [number, number, number, number, number];

/** Start and end of every recorded session within this distance (metres) are hidden. */
export const TRIM_METERS = 300;
/** Points closer than this to the previous kept point are dropped (smaller download). */
export const SIMPLIFY_METERS = 10;

export function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Splits points into one list per person and session, each sorted by time. */
export function groupSessions(points: SharedPoint[]): SharedPoint[][] {
  const groups = new Map<string, SharedPoint[]>();
  for (const p of points) {
    const key = `${p[0]}:${p[1]}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(p);
  }
  return [...groups.values()].map((g) => g.sort((a, b) => a[2] - b[2]));
}

/**
 * Hides where each session starts and ends (often home or a hotel): drops the points within
 * `meters` of the first point at the start and within `meters` of the last point at the end.
 * A session that never leaves that circle is dropped entirely.
 */
export function trimSessionEnds(session: SharedPoint[], meters = TRIM_METERS): SharedPoint[] {
  if (session.length === 0) return [];
  const first = session[0];
  const last = session[session.length - 1];
  let start = 0;
  while (start < session.length && haversine(first[3], first[4], session[start][3], session[start][4]) < meters) start++;
  let end = session.length - 1;
  while (end >= start && haversine(last[3], last[4], session[end][3], session[end][4]) < meters) end--;
  return start <= end ? session.slice(start, end + 1) : [];
}

/** Keeps a point only if it is at least `meters` from the previous kept one; the last point is always kept. */
export function simplifySession(session: SharedPoint[], meters = SIMPLIFY_METERS): SharedPoint[] {
  if (session.length <= 2) return session.slice();
  const out: SharedPoint[] = [session[0]];
  for (let i = 1; i < session.length - 1; i++) {
    const prev = out[out.length - 1];
    if (haversine(prev[3], prev[4], session[i][3], session[i][4]) >= meters) out.push(session[i]);
  }
  out.push(session[session.length - 1]);
  return out;
}

/** What a public viewer receives: sessions trimmed (if asked) and simplified. */
export function publicRoutes(points: SharedPoint[], trimEnds: boolean): SharedPoint[][] {
  return groupSessions(points)
    .map((s) => (trimEnds ? trimSessionEnds(s) : s))
    .filter((s) => s.length >= 2)
    .map((s) => simplifySession(s));
}
