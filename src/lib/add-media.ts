import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import type { SQLiteDatabase } from 'expo-sqlite';
import { createMedia } from '@/db/repo';
import type { MediaKind } from '@/db/types';
import { gpsFromExif, takenAtFromExif } from './exif';
import { importMediaFile } from './media-files';

export type AddMediaResult = {
  added: number;
  /** Items saved without any map position. */
  withoutLocation: number;
  error?: 'camera-denied' | 'library-denied';
};

const MAX_TRACK_MATCH_MS = 15 * 60 * 1000;

async function currentCoords(): Promise<{ lat: number; lng: number } | null> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 30000 });
    const pos = last ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch {
    return null;
  }
}

/** Finds the recorded track point closest in time to `ts` (within 15 minutes). */
async function coordsFromTrack(db: SQLiteDatabase, tripId: number, ts: number) {
  const row = await db.getFirstAsync<{ lat: number; lng: number; diff: number }>(
    'SELECT lat, lng, ABS(ts - ?) AS diff FROM track_points WHERE trip_id = ? ORDER BY diff LIMIT 1',
    ts,
    tripId
  );
  return row && row.diff <= MAX_TRACK_MATCH_MS ? { lat: row.lat, lng: row.lng } : null;
}

export async function addMediaToTrip(
  db: SQLiteDatabase,
  tripId: number,
  kind: MediaKind,
  source: 'camera' | 'library'
): Promise<AddMediaResult> {
  const mediaTypes: ImagePicker.MediaType[] = kind === 'photo' ? ['images'] : ['videos'];

  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return { added: 0, withoutLocation: 0, error: 'camera-denied' };
    const result = await ImagePicker.launchCameraAsync({ mediaTypes, quality: 0.8, videoMaxDuration: 120 });
    if (result.canceled || result.assets.length === 0) return { added: 0, withoutLocation: 0 };
    const coords = await currentCoords();
    let withoutLocation = 0;
    for (const asset of result.assets) {
      const path = await importMediaFile(tripId, asset.uri, kind);
      await createMedia(db, {
        tripId,
        kind,
        path,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        takenAt: Date.now(),
        durationMs: asset.duration ?? null,
      });
      if (!coords) withoutLocation++;
    }
    return { added: result.assets.length, withoutLocation };
  }

  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return { added: 0, withoutLocation: 0, error: 'library-denied' };
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes,
    allowsMultipleSelection: true,
    exif: true,
  });
  if (result.canceled || result.assets.length === 0) return { added: 0, withoutLocation: 0 };

  let withoutLocation = 0;
  for (const asset of result.assets) {
    const takenAt = takenAtFromExif(asset.exif) ?? Date.now();
    // Android's photo picker often strips GPS, so fall back to where the recorded track was at that time.
    const coords = gpsFromExif(asset.exif) ?? (await coordsFromTrack(db, tripId, takenAt));
    const path = await importMediaFile(tripId, asset.uri, kind);
    await createMedia(db, {
      tripId,
      kind,
      path,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      takenAt,
      durationMs: asset.duration ?? null,
    });
    if (!coords) withoutLocation++;
  }
  return { added: result.assets.length, withoutLocation };
}
