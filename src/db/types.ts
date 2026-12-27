/** Sync bookkeeping shared by rows that are backed up to the server. */
export type SyncFields = {
  /** Shared id with the server (32 hex chars). */
  uuid: string;
  /** 1 = changed locally, needs to be pushed. */
  dirty: number;
  /** 1 = the row already exists on the server. */
  on_server: number;
};

export type Trip = SyncFields & {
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
  /** 1 = uploaded to the server. */
  synced: number;
};

export type Poi = SyncFields & {
  id: number;
  trip_id: number;
  title: string;
  note: string;
  lat: number;
  lng: number;
  created_at: number;
};

export type MediaKind = 'photo' | 'video';

export type Media = SyncFields & {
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
  /** Object path in the Storage bucket once the file is uploaded. */
  remote_path: string | null;
};

export type TripSummary = Trip & {
  poi_count: number;
  media_count: number;
  distance_m: number;
};
