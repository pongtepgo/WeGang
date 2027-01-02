// The two colour palettes. Plain data (no app imports) so tests can check them.
import type { MapStyleElement } from 'react-native-maps';

// Google Maps style for the dark theme (based on Google's "night" example). Passed to MapView customMapStyle.
export const DARK_MAP_STYLE: MapStyleElement[] = [
  { elementType: 'geometry', stylers: [{ color: '#1d2433' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#9aa5b4' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0f1621' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#3b4a60' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#222d3f' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1c3328' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2e3a4e' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#1a2230' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#4a5870' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#d0d6de' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#263245' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0b2740' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#5b7a99' }] },
];

export const light = {
  primary: '#253C59', // navy: buttons, headings, icons
  primaryDark: '#1a2b41',
  onPrimary: '#ffffff', // text and icons on a primary background
  accent: '#D9B70D', // gold
  onAccent: '#253C59',
  ink: '#424242', // default text
  muted: '#6b7280',
  border: '#e3e7ee',
  background: '#ffffff',
  backgroundSoft: '#f4f6f9',
  surface: '#ffffff',
  danger: '#d32f2f',
  dangerSoft: '#fdecea',
  dangerStrong: '#8e1c1c',
  warnSoft: '#fff4e6',
  warnText: '#a8590a',
  success: '#2f8f5b',
  switchOff: '#f4f4f4',
  trackLine: '#2f6fdb', // route on the map: stays blue so it stands out from roads
  overlay: 'rgba(0,0,0,0.4)',
  statusBar: 'dark' as 'dark' | 'light',
  mapStyle: [] as MapStyleElement[],
};

// Dark: navy-black surfaces; the brand navy is too dark to read on them, so headings and primary buttons use a light
// steel blue with dark text on it. Gold stays the same (navy on gold keeps its contrast).
export const dark: typeof light = {
  primary: '#9DBBE3',
  primaryDark: '#7FA3D4',
  onPrimary: '#0F1B2B',
  accent: '#D9B70D',
  onAccent: '#253C59',
  ink: '#E4E8EE',
  muted: '#9AA5B4',
  border: '#2C384A',
  background: '#0F1621',
  backgroundSoft: '#1F2A39',
  surface: '#18212E',
  danger: '#EF5350',
  dangerSoft: '#3A1E22',
  dangerStrong: '#8e1c1c',
  warnSoft: '#3A2C16',
  warnText: '#F2B866',
  success: '#5CC48A',
  switchOff: '#5b6472',
  trackLine: '#5B9BFF',
  overlay: 'rgba(0,0,0,0.6)',
  statusBar: 'light',
  mapStyle: DARK_MAP_STYLE,
};
