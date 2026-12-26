import type { TrackPoint } from '@/db/types';

const EARTH_RADIUS_M = 6371000;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in meters between two coordinates. */
export function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Splits ordered points into one array per recording session. */
export function groupBySession(points: TrackPoint[]): TrackPoint[][] {
  const sessions = new Map<number, TrackPoint[]>();
  for (const p of points) {
    const list = sessions.get(p.session);
    if (list) list.push(p);
    else sessions.set(p.session, [p]);
  }
  return [...sessions.keys()].sort((a, b) => a - b).map((k) => sessions.get(k)!);
}

export function distanceOfSessions(sessions: TrackPoint[][]): number {
  let total = 0;
  for (const s of sessions) {
    for (let i = 1; i < s.length; i++) {
      total += haversine(s[i - 1].lat, s[i - 1].lng, s[i].lat, s[i].lng);
    }
  }
  return total;
}

/** Sum of (last - first) timestamp of each session, in milliseconds. */
export function durationOfSessions(sessions: TrackPoint[][]): number {
  let total = 0;
  for (const s of sessions) {
    if (s.length > 1) total += s[s.length - 1].ts - s[0].ts;
  }
  return total;
}
