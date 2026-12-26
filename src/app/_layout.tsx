// Must be first: registers the background location task before any navigation runs.
import '@/location/task';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SQLiteProvider } from 'expo-sqlite';
import { DB_NAME, migrateDb } from '@/db/schema';
import { I18nProvider, useI18n } from '@/i18n';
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
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SQLiteProvider databaseName={DB_NAME} onInit={migrateDb}>
      <I18nProvider>
        <StatusBar style="dark" />
        <RootStack />
      </I18nProvider>
    </SQLiteProvider>
  );
}
