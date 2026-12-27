import { Redirect } from 'expo-router';

// The OAuth redirect (wegang://auth/callback) opens this route. The sign-in itself is finished by
// WebBrowser.openAuthSessionAsync in AuthProvider, so just send the user back to settings.
export default function AuthCallback() {
  return <Redirect href="/settings" />;
}
