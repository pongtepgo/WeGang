export type Person = {
  key: string;
  name: string;
  avatarUrl: string | null;
  color: string;
  /** false = left the trip; their content stays */
  member: boolean;
  me: boolean;
};
export type Place = { id: string; title: string; note: string; lat: number; lng: number; at: number; by: string; type: ResolvedType };
export type MediaItem = {
  id: string;
  kind: 'photo' | 'video';
  caption: string;
  lat: number | null;
  lng: number | null;
  at: number;
  url: string;
  durationMs: number | null;
  by: string;
};
import type { PlanKindName } from '../../../src/lib/plan.ts';
import type { ResolvedType } from '../../../src/lib/poi-types.ts';

export type PlanItem = {
  id: string;
  kind: PlanKindName;
  title: string;
  note: string;
  lat: number;
  lng: number;
  position: number;
  plannedAt: number | null;
  doneAt: number | null;
  /** Person key of who ticked it (signed-in view only). */
  doneBy: string | null;
};
export type RoutePoint = { lat: number; lng: number; at: number };
export type Route = { key: string; by: string; points: RoutePoint[] };
export type LivePosition = { by: string; lat: number; lng: number; updatedAt: number };
export type TripData = {
  name: string;
  note: string;
  createdAt: number;
  people: Person[];
  places: Place[];
  media: MediaItem[];
  routes: Route[];
  /** Planned stops in order (empty when there is no plan, or the owner did not share it on a public link). */
  plan: PlanItem[];
  /** null = not available (public link) */
  live: LivePosition[] | null;
  /** Photo/video URLs stop working after this time (ms). */
  urlsExpireAt: number;
};
