// Must be first: registers the background location task before any navigation runs.
import '@/location/task';
import { useEffect } from 'react';
import { resumeLocationService } from '@/location/tracking';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SQLiteProvider } from 'expo-sqlite';
import { AuthProvider } from '@/auth/AuthProvider';
import { DB_NAME, migrateDb } from '@/db/schema';
import { I18nProvider, useI18n } from '@/i18n';
import { SyncProvider } from '@/sync/SyncProvider';
import { colors } from '@/theme';

function RootStack() {
  const { t } = useI18n();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.ink,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Screen name="index" options={{ title: t('trips.title') }} />
      <Stack.Screen name="settings" options={{ title: t('settings.title') }} />
      <Stack.Screen name="trip/new" options={{ title: t('tripForm.title'), presentation: 'modal' }} />
      <Stack.Screen name="trip/[id]/index" options={{ title: '' }} />
      <Stack.Screen name="trip/[id]/poi" options={{ title: t('poi.titleNew'), presentation: 'modal' }} />
      <Stack.Screen name="trip/[id]/media/[mediaId]" options={{ title: '' }} />
      <Stack.Screen name="trip/[id]/members" options={{ title: t('group.members') }} />
      <Stack.Screen name="poi-types" options={{ title: t('types.title') }} />
      <Stack.Screen name="trip/[id]/plan" options={{ title: t('plan.title') }} />
      <Stack.Screen name="trip/[id]/stop" options={{ title: t('stop.titleNew'), presentation: 'modal' }} />
      <Stack.Screen name="join" options={{ title: t('group.joinTitle'), presentation: 'modal' }} />
      <Stack.Screen name="auth/callback" options={{ headerShown: false }} />
    </Stack>
  );
}

export default function RootLayout() {
  // Brings the location service back after a restart if live sharing is still on.
  useEffect(() => {
    resumeLocationService();
  }, []);
  return (
    <SQLiteProvider databaseName={DB_NAME} onInit={migrateDb}>
      <I18nProvider>
        <AuthProvider>
          <SyncProvider>
            <StatusBar style="dark" />
            <RootStack />
          </SyncProvider>
        </AuthProvider>
      </I18nProvider>
    </SQLiteProvider>
  );
}
