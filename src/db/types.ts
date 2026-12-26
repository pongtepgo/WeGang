export type Trip = {
  id: number;
  name: string;
  note: string;
  created_at: number;
  updated_at: number;
};

export type TrackPoint = {
  id: number;
  trip_id: number;
  session: number;
  lat: number;
  lng: number;
  alt: number | null;
  accuracy: number | null;
  speed: number | null;
  ts: number;
};

export type Poi = {
  id: number;
  trip_id: number;
  title: string;
  note: string;
  lat: number;
  lng: number;
  created_at: number;
};

export type MediaKind = 'photo' | 'video';

export type Media = {
  id: number;
  trip_id: number;
  kind: MediaKind;
  /** Path relative to the app document directory, e.g. media/3/1700000000000.jpg */
  path: string;
  lat: number | null;
  lng: number | null;
  taken_at: number;
  caption: string;
  duration_ms: number | null;
};

export type TripSummary = Trip & {
  poi_count: number;
  media_count: number;
  distance_m: number;
};
