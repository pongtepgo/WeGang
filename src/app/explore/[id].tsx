import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, Share, StyleSheet, View } from 'react-native';
import { ActionSheet, type SheetAction } from '@/components/ActionSheet';
import { useConfirmedCall } from '@/components/EmergencyCallButtons';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { Button, Card } from '@/components/ui';
import { createPlanStop, listTrips, PlanError } from '@/db/repo';
import * as WebBrowser from 'expo-web-browser';
import { useI18n } from '@/i18n';
import { legalUrl } from '@/lib/web-links';
import { categoryName, placeName, shareText, type ExploreCategory, type ExplorePlace } from '@/lib/explore';
import { readExploreCache } from '@/lib/explore-data';
import { iconOf } from '@/lib/explore-ui';
import { directionsUrl, MAX_NOTE, MAX_TITLE } from '@/lib/plan';
import { colors, radius } from '@/theme';

/** Which kind of plan stop a category becomes. */
const planKindFor = (key: string | null) => (key === 'fuel' ? 'fuel' : key === 'rest' ? 'rest' : 'poi') as 'fuel' | 'rest' | 'poi';

export default function ExplorePlaceScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { t, lang } = useI18n();
  const call = useConfirmedCall();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [place, setPlace] = useState<ExplorePlace | null | undefined>(undefined);
  const [category, setCategory] = useState<ExploreCategory | null>(null);
  const [tripChoices, setTripChoices] = useState<SheetAction[] | null>(null);

  useEffect(() => {
    readExploreCache(db).then((cache) => {
      const p = cache?.places.find((x) => x.id === id) ?? null;
      setPlace(p);
      setCategory(cache?.categories.find((c) => c.id === p?.category_id) ?? null);
    });
  }, [db, id]);

  if (place === undefined) return <Text style={styles.muted}>{t('common.loading')}</Text>;
  if (place === null) return <Text style={[styles.muted, styles.pad]}>{t('explore.notFound')}</Text>;
  const name = placeName(place, lang);
  const located = place.lat !== null && place.lng !== null;

  async function addToPlan(p: ExplorePlace) {
    // Only my own trips: only the owner changes a plan.
    const mine = (await listTrips(db)).filter((trip) => trip.owner_id === null && trip.access_lost === 0).slice(0, 8);
    if (mine.length === 0) {
      Alert.alert(t('explore.noOwnTrips'));
      return;
    }
    setTripChoices(
      mine.map((trip) => ({
        label: trip.name,
        onPress: async () => {
          try {
            await createPlanStop(db, trip.id, {
              kind: planKindFor(category?.key ?? null),
              title: placeName(p, lang).slice(0, MAX_TITLE),
              note: [p.phones.join(', '), p.address].filter(Boolean).join('\n').slice(0, MAX_NOTE),
              lat: p.lat!,
              lng: p.lng!,
              plannedAt: null,
            });
            Alert.alert(t('explore.added', { trip: trip.name }), undefined, [
              { text: t('common.close'), style: 'cancel' },
              { text: t('plan.title'), onPress: () => router.push({ pathname: '/trip/[id]/plan', params: { id: String(trip.id) } }) },
            ]);
          } catch (e) {
            Alert.alert(e instanceof PlanError && e.reason === 'too_many' ? t('explore.planFull') : t('explore.addFailed'));
          }
        },
      }))
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: category ? categoryName(category, lang) : '' }} />
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: category?.color ?? colors.primary }]}>
          <Icon name={iconOf(category?.icon ?? '')} size={26} color="#fff" />
        </View>
        <Text style={styles.name}>{name}</Text>
      </View>
      {place.phones.map((phone) => (
        <Button key={phone} label={t('explore.call', { number: phone })} icon="phone" onPress={() => call(phone, name)} />
      ))}
      <View style={styles.actions}>
        {located && <Button label={t('explore.navigate')} icon="navigation" variant="secondary" compact onPress={() => Linking.openURL(directionsUrl(place.lat!, place.lng!))} style={styles.action} />}
        <Button label={t('explore.share')} icon="share-2" variant="secondary" compact onPress={() => Share.share({ message: shareText(place, lang) })} style={styles.action} />
      </View>
      {located && <Button label={t('explore.addToPlan')} icon="list-checks" variant="accent" onPress={() => addToPlan(place)} />}
      {place.url && <Button label={t('explore.website')} icon="external-link" variant="secondary" onPress={() => Linking.openURL(place.url!)} />}
      <Card style={styles.details}>
        {place.address ? <Field label={t('explore.address')} value={place.address} /> : null}
        {place.hours ? <Field label={t('explore.hours')} value={place.hours} /> : null}
        {place.note ? <Field label={t('explore.note')} value={place.note} /> : null}
        <View style={styles.verified}>
          <Icon name={place.verified_at ? 'badge-check' : 'clock'} size={16} color={place.verified_at ? colors.success : colors.muted} />
          <Text style={styles.muted}>{place.verified_at ? t('explore.verified', { date: place.verified_at }) : t('explore.notVerified')}</Text>
        </View>
      </Card>
      <Text style={styles.disclaimer}>{t('explore.disclaimer')}</Text>
      {place.source === 'osm' && (
                  <Text style={[styles.muted, styles.osmLink]} onPress={() => { const url = legalUrl('open-data', lang); if (url) WebBrowser.openBrowserAsync(url); }} accessibilityRole="link">
                    {t('explore.osm')}
                  </Text>
                )}
      <ActionSheet visible={tripChoices !== null} title={t('explore.chooseTrip')} actions={tripChoices ?? []} onClose={() => setTripChoices(null)} />
    </ScrollView>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  osmLink: { textDecorationLine: 'underline' },
  container: { padding: 16, gap: 10, paddingBottom: 40 },
  pad: { padding: 24 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  icon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1, fontSize: 20, fontWeight: '700', color: colors.primary },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1 },
  details: { gap: 10 },
  field: { gap: 2 },
  fieldLabel: { fontSize: 12, fontWeight: '600', color: colors.muted },
  fieldValue: { fontSize: 15, color: colors.ink, lineHeight: 22 },
  verified: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  muted: { fontSize: 12, color: colors.muted, padding: 0 },
  disclaimer: { fontSize: 12, color: colors.ink, backgroundColor: colors.backgroundSoft, borderRadius: radius.sm, padding: 10, lineHeight: 18 },
});
