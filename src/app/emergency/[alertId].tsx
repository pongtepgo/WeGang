import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useAuth } from '@/auth/AuthProvider';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { Button, Card } from '@/components/ui';
import { useI18n } from '@/i18n';
import { EMERGENCY_NUMBERS, mapsUrl, memberStatuses, type MemberStatus } from '@/lib/emergency';
import { ackEmergency, closeEmergency, fetchAlertDetail, type AlertDetail } from '@/lib/emergency-api';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { colors, radius } from '@/theme';
import type { IconName } from '@/theme/icon-glyphs';

const STATUS_ICON: Record<MemberStatus, { name: IconName; color: string }> = {
  sender: { name: 'siren', color: colors.danger },
  acked: { name: 'circle-check', color: colors.success },
  sent: { name: 'bell', color: colors.muted },
  no_device: { name: 'bell-off', color: colors.danger },
  unknown: { name: 'clock', color: colors.muted },
};

export default function EmergencyDetailScreen() {
  const { t, lang } = useI18n();
  const { user } = useAuth();
  const { alertId } = useLocalSearchParams<{ alertId: string }>();
  const [detail, setDetail] = useState<AlertDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const me = user?.id?.toLowerCase() ?? null;

  const load = useCallback(async () => {
    if (!supabase || !alertId) return;
    try {
      const d = await fetchAlertDetail(supabase, alertId);
      setDetail(d);
      setFailed(d === null);
    } catch {
      setFailed(true);
    }
  }, [alertId]);
  // Refresh while the screen is open: people acknowledge and the sender may end the alert.
  useFocusEffect(
    useCallback(() => {
      void load();
      const timer = setInterval(load, 10000);
      return () => clearInterval(timer);
    }, [load])
  );

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
      await load();
    } catch {
      Alert.alert(t('emergency.loadFailed'));
    } finally {
      setBusy(false);
    }
  }

  if (!detail) {
    return (
      <View style={styles.container}>
        <Stack.Screen options={{ title: t('emergency.detail.title') }} />
        <Text style={styles.muted}>{failed ? t('emergency.loadFailed') : t('common.loading')}</Text>
      </View>
    );
  }
  const { alert, ackedBy, members, names } = detail;
  const isSender = me === alert.sender_id;
  const iAcked = me !== null && ackedBy.includes(me);
  const senderName = names[alert.sender_id] || t('group.unknownMember');
  const statuses = memberStatuses(alert, members, ackedBy);
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: t('emergency.detail.title') }} />
      <Card style={styles.head}>
        <View style={styles.row}>
          <Icon name="siren" size={26} color={colors.danger} />
          <Text style={styles.title}>{t('emergency.from', { name: senderName })}</Text>
        </View>
        <Text style={styles.kind}>{t(`emergency.kind.${alert.kind}` as 'emergency.kind.other')}</Text>
        {alert.message ? <Text style={styles.body}>{alert.message}</Text> : null}
        <Text style={styles.muted}>{detail.tripName ? `${detail.tripName} · ` : ''}{t('emergency.at', { time: formatDateTime(Date.parse(alert.created_at), lang) })}</Text>
        {alert.closed_at && <Text style={styles.ok}>{t('emergency.closedAt', { time: formatDateTime(Date.parse(alert.closed_at), lang) })}</Text>}
      </Card>
      {alert.lat !== null && alert.lng !== null ? (
        <Button label={t('emergency.openMap')} icon="map-pin" onPress={() => Linking.openURL(mapsUrl(alert.lat!, alert.lng!))} />
      ) : (
        <Text style={styles.muted}>{t('emergency.noLocation')}</Text>
      )}
      {!isSender && !alert.closed_at &&
        (iAcked ? <Text style={styles.ok}>{t('emergency.acked')}</Text> : <Button label={t('emergency.ack')} icon="check" variant="accent" loading={busy} onPress={() => run(() => ackEmergency(supabase!, alert.id))} />)}
      {isSender && !alert.closed_at && <Button label={t('emergency.closeBtn')} variant="secondary" loading={busy} onPress={() => run(() => closeEmergency(supabase!, alert.id))} />}
      <Text style={styles.section}>{t('emergency.members')}</Text>
      <Card style={styles.list}>
        {statuses.map(({ userId, status }) => (
          <View key={userId} style={styles.member}>
            <Icon name={STATUS_ICON[status].name} size={18} color={STATUS_ICON[status].color} />
            <View style={styles.memberText}>
              <Text style={styles.memberName}>{userId === me ? t('group.you') : names[userId] || t('group.unknownMember')}</Text>
              <Text style={styles.muted}>{t(`emergency.status.${status}` as 'emergency.status.acked')}</Text>
            </View>
          </View>
        ))}
      </Card>
      <Text style={styles.muted}>{t('emergency.notGuaranteed')}</Text>
      <View style={styles.row}>
        <Button label={t('emergency.call191')} icon="phone" variant="secondary" onPress={() => Linking.openURL(`tel:${EMERGENCY_NUMBERS.police}`)} style={styles.half} />
        <Button label={t('emergency.call1669')} icon="phone" variant="secondary" onPress={() => Linking.openURL(`tel:${EMERGENCY_NUMBERS.medical}`)} style={styles.half} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 40 },
  head: { gap: 6, borderColor: colors.danger },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 20, fontWeight: '700', color: colors.danger },
  kind: { fontSize: 16, fontWeight: '600', color: colors.primary },
  body: { fontSize: 15, color: colors.ink, lineHeight: 22 },
  muted: { fontSize: 12, color: colors.muted },
  ok: { fontSize: 14, color: colors.success, fontWeight: '600' },
  section: { fontSize: 13, fontWeight: '700', color: colors.primary, textTransform: 'uppercase', marginTop: 6 },
  list: { gap: 10 },
  member: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  memberText: { flex: 1 },
  memberName: { fontSize: 15, color: colors.ink },
  half: { flex: 1, paddingHorizontal: 4 },
});
