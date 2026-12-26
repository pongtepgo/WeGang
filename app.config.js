// Adds the Google Maps keys from environment variables (see .env.example).
// app.json cannot read env vars, so the react-native-maps plugin is added here.
module.exports = ({ config }) => {
  const androidKey = process.env.GOOGLE_MAPS_API_KEY_ANDROID;
  const iosKey = process.env.GOOGLE_MAPS_API_KEY_IOS;
  if (!androidKey || !iosKey) {
    console.warn(
      '[WeGang] GOOGLE_MAPS_API_KEY_ANDROID / GOOGLE_MAPS_API_KEY_IOS not set. ' +
        'Google Maps works in Expo Go on Android, but standalone builds will show a blank map.'
    );
  }
  return {
    ...config,
    plugins: [
      ...(config.plugins ?? []),
      [
        'react-native-maps',
        {
          androidGoogleMapsApiKey: androidKey,
          iosGoogleMapsApiKey: iosKey,
        },
      ],
    ],
  };
};
