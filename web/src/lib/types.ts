export type Person = {
  key: string;
  name: string;
  avatarUrl: string | null;
  color: string;
  /** false = left the trip; their content stays */
  member: boolean;
  me: boolean;
};
export type Place = { id: string; title: string; note: string; lat: number; lng: number; at: number; by: string };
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
  /** null = not available (public link) */
  live: LivePosition[] | null;
  /** Photo/video URLs stop working after this time (ms). */
  urlsExpireAt: number;
};
