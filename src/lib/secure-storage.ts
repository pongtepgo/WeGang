import * as SecureStore from 'expo-secure-store';

// SecureStore values can be rejected when large (older iOS limit is about 2 KB), and an auth
// session is bigger than that. Split values into small pieces: <key>.n holds the piece count.
const CHUNK_CHARS = 600; // up to 1800 bytes even for 3-byte characters

async function readCount(key: string): Promise<number> {
  const raw = await SecureStore.getItemAsync(`${key}.n`);
  const n = raw ? Number(raw) : 0;
  return Number.isFinite(n) ? n : 0;
}

/** Storage adapter for supabase-js that keeps the session in the OS keychain/keystore. */
export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const count = await readCount(key);
    if (count === 0) return null;
    let value = '';
    for (let i = 0; i < count; i++) {
      const part = await SecureStore.getItemAsync(`${key}.${i}`);
      if (part === null) return null; // incomplete data: treat as signed out
      value += part;
    }
    return value;
  },

  async setItem(key: string, value: string): Promise<void> {
    const previous = await readCount(key);
    const pieces: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK_CHARS) pieces.push(value.slice(i, i + CHUNK_CHARS));
    if (pieces.length === 0) pieces.push('');
    for (let i = 0; i < pieces.length; i++) await SecureStore.setItemAsync(`${key}.${i}`, pieces[i]);
    await SecureStore.setItemAsync(`${key}.n`, String(pieces.length));
    for (let i = pieces.length; i < previous; i++) await SecureStore.deleteItemAsync(`${key}.${i}`);
  },

  async removeItem(key: string): Promise<void> {
    const count = await readCount(key);
    for (let i = 0; i < count; i++) await SecureStore.deleteItemAsync(`${key}.${i}`);
    await SecureStore.deleteItemAsync(`${key}.n`);
  },
};
