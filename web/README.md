# WeGang web (Phase 5)

Read-only web viewer for trips. Two ways in:

- `/s/<token>`: public share link created by the trip owner in the app (no sign-in). Data comes from the
  `shared-trip` Edge Function; photos/videos use signed URLs that expire after 1 hour (the page reloads them).
- `/` and `/trip/<id>`: sign in with Google to see your own and shared trips, including live locations.

Vite + React + TypeScript. It imports two plain TS files from the repo root
(`supabase/functions/_shared/route.ts`, `src/live/logic.ts`) so the rules stay identical to the app and the function.

## Local development

```bash
cd web
cp .env.example .env.local   # fill in the values
npm install
npm run dev                  # http://localhost:5173
```

## Deploy (Cloudflare, free)

Workers (current default): Create application → From Git repository → WeGang; root directory `web`,
build command `npm run build`, deploy command `npx wrangler deploy` (uses `wrangler.jsonc`, static assets only).
The `VITE_*` values must be **build** variables (Settings → Build → Variables and secrets).

Pages (older flow) also works with the settings below.


- Build command `npm run build`, output directory `dist`, root directory `web`
- Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_GOOGLE_MAPS_API_KEY`,
  optional `VITE_GOOGLE_MAPS_MAP_ID`, and `NODE_VERSION=22`
- Every unknown path loads `index.html` (client-side routes): `not_found_handling` in `wrangler.jsonc` for Workers,
  the default single-page fallback for Pages. `public/_headers` sets security headers

Supabase: add `https://<site>/**` to Auth → URL Configuration → Redirect URLs, and deploy the function with
`npx supabase functions deploy shared-trip --no-verify-jwt --project-ref <ref>`.
