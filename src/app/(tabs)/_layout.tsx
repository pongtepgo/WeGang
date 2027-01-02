import { Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { useI18n } from '@/i18n';
import { colors } from '@/theme';
import { fontFamilyFor } from '@/theme/fonts';
import type { IconName } from '@/theme/icon-glyphs';

function TabIcon({ name, focused }: { name: IconName; focused: boolean }) {
  // Selected tab: navy icon on a gold pill (navy on gold keeps the contrast readable).
  return (
    <View style={[styles.pill, focused && styles.pillOn]}>
      <Icon name={name} size={22} color={focused ? colors.onAccent : colors.muted} />
    </View>
  );
}

export default function TabsLayout() {
  const { t, lang } = useI18n();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.primary,
        headerTitleStyle: { fontFamily: fontFamilyFor(lang, 600), color: colors.primary },
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: colors.background },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontFamily: fontFamilyFor(lang, 500), fontSize: 11 },
        tabBarStyle: { borderTopColor: colors.border, backgroundColor: colors.surface },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t('tabs.trips'), headerTitle: t('trips.title'), tabBarIcon: ({ focused }) => <TabIcon name="route" focused={focused} /> }}
      />
      <Tabs.Screen name="explore" options={{ title: t('tabs.explore'), tabBarIcon: ({ focused }) => <TabIcon name="compass" focused={focused} /> }} />
      <Tabs.Screen name="market" options={{ title: t('tabs.market'), tabBarIcon: ({ focused }) => <TabIcon name="store" focused={focused} /> }} />
      <Tabs.Screen
        name="me"
        options={{ title: t('tabs.me'), headerTitle: t('settings.title'), tabBarIcon: ({ focused }) => <TabIcon name="user-round" focused={focused} /> }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  pill: { width: 52, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  pillOn: { backgroundColor: colors.accent },
});
