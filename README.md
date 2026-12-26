# WeGang

Travel companion app for solo and group trips (React Native + Expo, TypeScript).
Phase 1 is single-user and fully offline: trips, background route recording, places (POI),
photos/videos pinned to coordinates, and GPX export. Thai / English UI.

## Roadmap

1. **Solo (this phase):** local data (SQLite), route recording, places, media, GPX export
2. Supabase backend, login, sync
3. Group trips and invite links
4. Live location sharing
5. Web viewer for shared memories

## Develop

```bash
npm install
cp .env.example .env     # add Google Maps keys (see below)
npx expo start           # scan the QR code with Expo Go
```

Expo Go (Android) is enough for maps, places, photos/videos and GPX export.
**Background route recording needs a development build** (iOS does not support it in Expo Go).

### Android APK for testing (e.g. a Xiaomi phone)

```bash
npm install -g eas-cli
eas login
eas build --platform android --profile development   # APK with dev tools, hot reload via `npx expo start`
eas build --platform android --profile preview       # standalone APK
```

Set the Google Maps keys as EAS environment variables (`GOOGLE_MAPS_API_KEY_ANDROID`,
`GOOGLE_MAPS_API_KEY_IOS`) or keep them in a local `.env` that is **not** committed.
Restrict each key in Google Cloud Console to this app's package name / bundle id
(`com.pongtepgo.wegang`) and the Maps SDK for Android / iOS only.

### Xiaomi (MIUI / HyperOS) background tracking

Xiaomi aggressively stops background apps. On the phone: enable **Autostart** for WeGang,
set battery saver to **No restrictions**, allow location **all the time**, and lock the app in
the recent-apps screen. The same guide is shown inside the app under Settings.

## Project layout

```
src/app/        Expo Router screens (trip list, trip detail, place form, media viewer, settings)
src/db/         SQLite schema + repository functions
src/location/   Background tracking task, recording controller, presets
src/lib/        GPX, geo maths, EXIF parsing, media file handling
src/i18n/       Thai / English strings and provider
```

## Checks

```bash
npm run typecheck
npx expo-doctor
```
