import { File, Paths } from 'expo-file-system';
import type { Media, Poi, TrackPoint, Trip } from '@/db/types';
import { groupBySession } from './geo';

const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const iso = (ts: number) => new Date(ts).toISOString();

/**
 * `names` maps a member's user id (32 hex characters) to a display name. Other members' routes become
 * their own `trk` named "<trip> - <name>", and their places and media get "Added by <name>" in the description.
 */
export function buildGpx(trip: Trip, points: TrackPoint[], pois: Poi[], media: Media[], names: Map<string, string> = new Map()): string {
  const nameOf = (authorId: string) => names.get(authorId) || 'Friend';
  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(
    '<gpx version="1.1" creator="WeGang" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">'
  );
  lines.push('  <metadata>');
  lines.push(`    <name>${escapeXml(trip.name)}</name>`);
  if (trip.note) lines.push(`    <desc>${escapeXml(trip.note)}</desc>`);
  lines.push(`    <time>${iso(trip.created_at)}</time>`);
  lines.push('  </metadata>');

  for (const p of pois) {
    lines.push(`  <wpt lat="${p.lat}" lon="${p.lng}">`);
    lines.push(`    <time>${iso(p.created_at)}</time>`);
    lines.push(`    <name>${escapeXml(p.title)}</name>`);
    const poiDesc = [p.author_id ? `Added by ${nameOf(p.author_id)}` : '', p.note].filter(Boolean).join(' - ');
    if (poiDesc) lines.push(`    <desc>${escapeXml(poiDesc)}</desc>`);
    lines.push('  </wpt>');
  }
  for (const m of media) {
    if (m.lat === null || m.lng === null) continue;
    lines.push(`  <wpt lat="${m.lat}" lon="${m.lng}">`);
    lines.push(`    <time>${iso(m.taken_at)}</time>`);
    lines.push(`    <name>${escapeXml(m.kind === 'photo' ? 'Photo' : 'Video')}</name>`);
    const mediaDesc = [m.author_id ? `Added by ${nameOf(m.author_id)}` : '', m.caption].filter(Boolean).join(' - ');
    if (mediaDesc) lines.push(`    <desc>${escapeXml(mediaDesc)}</desc>`);
    lines.push('  </wpt>');
  }

  // One track per person: mine first, then each other member.
  const authors = [null, ...new Set(points.filter((p) => p.author_id !== null).map((p) => p.author_id as string))];
  for (const author of authors) {
    const sessions = groupBySession(points.filter((p) => p.author_id === author)).filter((sess) => sess.length > 0);
    if (sessions.length === 0) continue;
    lines.push('  <trk>');
    lines.push(`    <name>${escapeXml(author === null ? trip.name : `${trip.name} - ${nameOf(author)}`)}</name>`);
    for (const sess of sessions) {
      lines.push('    <trkseg>');
      for (const pt of sess) {
        lines.push(`      <trkpt lat="${pt.lat}" lon="${pt.lng}">`);
        if (pt.alt !== null) lines.push(`        <ele>${pt.alt}</ele>`);
        lines.push(`        <time>${iso(pt.ts)}</time>`);
        lines.push('      </trkpt>');
      }
      lines.push('    </trkseg>');
    }
    lines.push('  </trk>');
  }
  lines.push('</gpx>');
  return lines.join('\n') + '\n';
}

/** Writes the GPX into the cache directory and returns its file URI. */
export async function writeGpxFile(trip: Trip, gpx: string): Promise<string> {
  const safeName = trip.name.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40) || 'trip';
  const file = new File(Paths.cache, `${safeName}-${trip.id}.gpx`);
  if (file.exists) file.delete();
  file.create();
  await file.write(gpx);
  return file.uri;
}
