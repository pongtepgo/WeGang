import { openDatabaseSync } from 'expo-sqlite';
import { dark, light } from './palettes';

// Brand tokens. Gold is an accent only: on white its contrast is about 2:1, so text on gold is always navy (about 5.7:1).
//
// Light or dark is chosen once, when the app starts: every screen builds its styles from `colors` when it loads.
// Changing the theme saves the choice and restarts the app (see src/lib/theme-choice.ts). The choice is read here
// synchronously from the same SQLite file, before any screen loads.
export type ThemeName = 'light' | 'dark';
export const THEME_KV = 'theme';
const DB_FILE = 'wegang.db'; // same as DB_NAME in src/db/schema.ts (not imported, to keep this file light)

function savedTheme(): ThemeName {
  try {
    const db = openDatabaseSync(DB_FILE);
    try {
      const row = db.getFirstSync<{ value: string | null }>('SELECT value FROM kv WHERE key = ?', THEME_KV);
      return row?.value === 'dark' ? 'dark' : 'light';
    } finally {
      db.closeSync();
    }
  } catch {
    return 'light'; // first launch: the database is not there yet
  }
}

export const themeName: ThemeName = savedTheme();
export const colors = themeName === 'dark' ? dark : light;
/** Brand navy that never changes (the welcome screens are navy in both themes). */
export const brand = { navy: '#253C59', gold: '#D9B70D' } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 24 };
