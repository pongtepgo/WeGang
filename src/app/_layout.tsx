// Must be first: registers the background location task before any navigation runs.
import '@/location/task';
import { useFonts } from 'expo-font';
import { useEffect, useState } from 'react';
import { resumeLocationService } from '@/location/tracking';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { AuthProvider } from '@/auth/AuthProvider';
import { NotificationEffects } from '@/components/NotificationEffects';
import { DB_NAME, migrateDb } from '@/db/schema';
import { getKv } from '@/db/repo';
import { I18nProvider, useI18n } from '@/i18n';
import { SyncProvider } from '@/sync/SyncProvider';
import { colors } from '@/theme';
import { FONT_FILES, fontFamilyFor } from '@/theme/fonts';

function RootStack() {
  const { t, lang } = useI18n();
  const db = useSQLiteContext();
  const router = useRouter();
  const pathname = usePathname();
  // The welcome screens show once, on the first launch. The flag is read again on every path change,
  // so finishing the welcome (which sets it) is seen before the app returns to the trip list.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    getKv(db, 'welcome_seen').then((v) => {
      if (!active) return;
      if (v !== '1' && pathname === '/') router.replace('/welcome');
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [db, pathname, router]);
  if (!ready) return null;
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.primary,
        headerTitleStyle: { fontFamily: fontFamilyFor(lang, 600), color: colors.primary },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="welcome" options={{ headerShown: false, gestureEnabled: false }} />
      <Stack.Screen name="trip/new" options={{ title: t('tripForm.title'), presentation: 'modal' }} />
      <Stack.Screen name="trip/[id]/index" options={{ title: '' }} />
      <Stack.Screen name="trip/[id]/poi" options={{ title: t('poi.titleNew'), presentation: 'modal' }} />
      <Stack.Screen name="trip/[id]/media/[mediaId]" options={{ title: '' }} />
      <Stack.Screen name="trip/[id]/members" options={{ title: t('group.members') }} />
      <Stack.Screen name="poi-types" options={{ title: t('types.title') }} />
      <Stack.Screen name="trip/[id]/plan" options={{ title: t('plan.title') }} />
      <Stack.Screen name="trip/[id]/stop" options={{ title: t('stop.titleNew'), presentation: 'modal' }} />
      <Stack.Screen name="join" options={{ title: t('group.joinTitle'), presentation: 'modal' }} />
      <Stack.Screen name="explore/[id]" options={{ title: '' }} />
      <Stack.Screen name="explore/article/[id]" options={{ title: '' }} />
      <Stack.Screen name="emergency/send" options={{ title: t('emergency.title'), presentation: 'modal' }} />
      <Stack.Screen name="emergency/[alertId]" options={{ title: t('emergency.detail.title') }} />
      <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
    </Stack>
  );
}
export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts(FONT_FILES);
  // Brings the location service back after a restart if live sharing is still on.
  useEffect(() => {
    resumeLocationService();
  }, []);
  // Without the fonts the app would render in the system font; a failed load must not block the app.
  if (!fontsLoaded && !fontError) return null;
  return (
    <SQLiteProvider databaseName={DB_NAME} onInit={migrateDb}>
      <I18nProvider>
        <AuthProvider>
          <SyncProvider>
            <StatusBar style={colors.statusBar} />
            <NotificationEffects />
            <RootStack />
          </SyncProvider>
        </AuthProvider>
      </I18nProvider>
    </SQLiteProvider>
  );
}
