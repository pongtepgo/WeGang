import { Directory, File, Paths } from 'expo-file-system';
import type { MediaKind } from '@/db/types';

/** Media is stored under <documents>/media/<tripId>/. Paths in the DB are relative to <documents>. */
function tripDir(tripId: number) {
  return new Directory(Paths.document, 'media', String(tripId));
}

export function resolveMediaUri(relativePath: string): string {
  return new File(Paths.document, relativePath).uri;
}

export function mediaFileExists(relativePath: string): boolean {
  return new File(Paths.document, relativePath).exists;
}

/** Copies a picked/captured file into the app's own storage and returns the relative path. */
export async function importMediaFile(tripId: number, sourceUri: string, kind: MediaKind): Promise<string> {
  const dir = tripDir(tripId);
  dir.create({ intermediates: true, idempotent: true });
  const source = new File(sourceUri);
  const ext = source.extension || (kind === 'photo' ? '.jpg' : '.mp4');
  const fileName = `${Date.now()}-${Math.floor(Math.random() * 1e6)}${ext}`;
  const dest = new File(dir, fileName);
  await source.copy(dest);
  return `media/${tripId}/${fileName}`;
}

export function deleteMediaFile(relativePath: string) {
  try {
    const file = new File(Paths.document, relativePath);
    if (file.exists) file.delete();
  } catch {
    // Missing or locked file: nothing more we can do, the DB row is already gone.
  }
}

export function deleteTripMediaFolder(tripId: number) {
  try {
    const dir = tripDir(tripId);
    if (dir.exists) dir.delete();
  } catch {
    // Ignore: leftover files are harmless and will not be referenced anymore.
  }
}
