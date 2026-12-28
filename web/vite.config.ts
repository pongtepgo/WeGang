import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // The route helpers are shared with the Edge Function in ../supabase/functions/_shared.
  server: { fs: { allow: ['..'] } },
});
