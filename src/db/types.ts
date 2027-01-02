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
  /** Owner's user id when the trip belongs to someone else; null when I own it. */
  owner_id: string | null;
  /** 1 = I lost access to this shared trip; the local copy is kept but not synced. */
  access_lost: number;
  /** Server time up to which other members' route points were pulled. */
  pulled_at: string | null;
  /** Departure time (ms) or null. Set by the owner. */
  depart_at: number | null;
  /** Minutes before departure to remind, as "1440,60,10" (see src/lib/reminders.ts). Set by the owner. */
  remind_offsets: string;
  /** 1 = this phone does not remind for this trip (not synced). */
  remind_muted: number;
};

/** Who added a row: null = me, otherwise the member's user id (32 hex characters). */
export type Authored = { author_id: string | null };

export type TripMember = {
  trip_id: number;
  user_id: string;
  /** 'former' = left or removed, but their content is still in the trip. */
  role: 'owner' | 'member' | 'former';
  joined_at: number;
  display_name: string;
  avatar_url: string | null;
  /** Uploaded picture (avatars bucket); wins over the Google picture in avatar_url. */
  avatar_path: string | null;
};

export type TrackPoint = Authored & {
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

export type Poi = SyncFields & Authored & {
  id: number;
  trip_id: number;
  title: string;
  note: string;
  lat: number;
  lng: number;
  created_at: number;
  /** Built-in key or custom type id; null = general. */
  type: string | null;
};

export type MediaKind = 'photo' | 'video';

export type Media = SyncFields & Authored & {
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
  /** Length of my own recorded route. */
  distance_m: number;
  /** People currently in the trip (1 for a solo trip). */
  member_count: number;
  /** Display name of the owner when someone else shared the trip with me. */
  owner_name: string | null;
};

export type PlanKind = 'start' | 'meetup' | 'poi' | 'rest' | 'fuel' | 'destination' | 'other';

/** A stop planned before the trip. The trip owner writes it; everyone in the trip can tick it as reached. */
export type PlanStop = SyncFields & {
  id: number;
  trip_id: number;
  kind: PlanKind;
  title: string;
  note: string;
  lat: number;
  lng: number;
  /** 0-based order within the trip. */
  position: number;
  /** Planned arrival (ms), if the owner set one. */
  planned_at: number | null;
  /** When it was ticked as reached (ms), or null. */
  done_at: number | null;
  /** Who ticked it: user id (32 hex characters); null = me (when done_at is set). */
  done_by: string | null;
  /** 1 = the tick changed here and still has to be sent. */
  done_dirty: number;
  created_at: number;
};

/** A custom place type. owner_id null = mine; otherwise the trip owner's (read-only here). */
export type PoiType = {
  id: number;
  uuid: string;
  owner_id: string | null;
  /** Fallback label (the Thai name if there is one, else the English one). */
  name: string;
  name_th: string | null;
  name_en: string | null;
  emoji: string;
  color: string;
  position: number;
  dirty: number;
  on_server: number;
  created_at: number;
};
