type Exif = Record<string, unknown>;

function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
}

/** Parses "13/1,45/1,3000/100" style degrees/minutes/seconds into decimal degrees. */
function parseDms(v: unknown): number | null {
  if (typeof v !== 'string' || !v.includes(',')) return null;
  const parts = v.split(',').map((p) => {
    const [n, d] = p.split('/');
    const num = Number(n);
    const den = d === undefined ? 1 : Number(d);
    return den ? num / den : NaN;
  });
  if (parts.length !== 3 || parts.some((p) => !Number.isFinite(p))) return null;
  return parts[0] + parts[1] / 60 + parts[2] / 3600;
}

const asRecord = (v: unknown): Exif | null => (v && typeof v === 'object' ? (v as Exif) : null);

/** Reads GPS from picker EXIF (Android flat keys or iOS "{GPS}" block). Returns null when absent. */
export function gpsFromExif(exif: Exif | null | undefined): { lat: number; lng: number } | null {
  if (!exif) return null;
  const gps = asRecord(exif['{GPS}']) ?? asRecord(exif.GPS);
  let lat = toNumber(exif.GPSLatitude ?? gps?.Latitude) ?? parseDms(exif.GPSLatitude);
  let lng = toNumber(exif.GPSLongitude ?? gps?.Longitude) ?? parseDms(exif.GPSLongitude);
  if (lat === null || lng === null) return null;
  const latRef = exif.GPSLatitudeRef ?? gps?.LatitudeRef;
  const lngRef = exif.GPSLongitudeRef ?? gps?.LongitudeRef;
  if (latRef === 'S' && lat > 0) lat = -lat;
  if (lngRef === 'W' && lng > 0) lng = -lng;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
  return { lat, lng };
}

/** Reads "YYYY:MM:DD HH:MM:SS" (local time, no zone) from EXIF. */
export function takenAtFromExif(exif: Exif | null | undefined): number | null {
  if (!exif) return null;
  const raw = exif.DateTimeOriginal ?? exif.DateTimeDigitized ?? exif.DateTime;
  if (typeof raw !== 'string') return null;
  const m = raw.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const ts = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])).getTime();
  return Number.isFinite(ts) ? ts : null;
}
