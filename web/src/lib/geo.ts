import { haversine } from '../../../supabase/functions/_shared/route.ts';
import type { Route } from './types';

export function routeDistance(routes: Route[]): number {
  let total = 0;
  for (const r of routes) {
    for (let i = 1; i < r.points.length; i++) {
      total += haversine(r.points[i - 1].lat, r.points[i - 1].lng, r.points[i].lat, r.points[i].lng);
    }
  }
  return total;
}
