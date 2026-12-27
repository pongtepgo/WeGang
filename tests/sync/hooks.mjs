// Lets the app's TypeScript modules run in plain Node: swaps native modules for stubs and resolves
// the "@/" alias and extension-less relative imports.
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const STUBS = new URL('./stubs.mjs', import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'expo-file-system' || specifier === '@/lib/supabase') return { url: STUBS, shortCircuit: true };
    if (specifier.startsWith('@/')) {
      for (const ext of ['.ts', '.tsx']) {
        const p = SRC + specifier.slice(2) + ext;
        if (existsSync(p)) return { url: pathToFileURL(p).href, shortCircuit: true };
      }
    }
    if (specifier.startsWith('./') && context.parentURL?.startsWith('file://')) {
      const base = dirname(fileURLToPath(context.parentURL));
      for (const ext of ['.ts', '.tsx']) {
        const p = `${base}/${specifier.slice(2)}${ext}`;
        if (existsSync(p)) return { url: pathToFileURL(p).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});
