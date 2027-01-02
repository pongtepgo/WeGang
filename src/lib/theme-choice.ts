import type { SQLiteDatabase } from 'expo-sqlite';
import * as Updates from 'expo-updates';
import { DevSettings } from 'react-native';
import { setKv } from '@/db/repo';
import { THEME_KV, type ThemeName } from '@/theme';

/** Saves the theme and restarts the app so every screen is drawn with the new colours. */
export async function switchTheme(db: SQLiteDatabase, theme: ThemeName) {
  await setKv(db, THEME_KV, theme);
  try {
    await Updates.reloadAsync();
  } catch {
    DevSettings.reload(); // development builds have no update to reload into
  }
}
