import * as Location from 'expo-location';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Linking, Pressable, ScrollView, StyleSheet, Vibration, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { Text, TextInput } from '@/components/Text';
import { Button } from '@/components/ui';
import { getTrip } from '@/db/repo';
import { useI18n } from '@/i18n';
import { COUNTDOWN_SECONDS, dashUuid, EMERGENCY_KINDS, EMERGENCY_NUMBERS, HOLD_MS, MESSAGE_MAX, type EmergencyKind } from '@/lib/emergency';
import { SendFailure, sendEmergency, type SendResult } from '@/lib/emergency-api';
import { supabase } from '@/lib/supabase';
import { colors, radius } from '@/theme';

type Phase = 'form' | 'countdown' | 'sending' | 'done' | 'error';
type Fix = { lat: number; lng: number } | 'loading' | null;

/** Waits for a value for at most `ms`; null when it takes longer. */
const within = <T,>(promise: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);

export default function EmergencySendScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { t } = useI18n();
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const [tripUuid, setTripUuid] = useState<string | null>(null);
  const [kind, setKind] = useState<EmergencyKind | null>(null);
  const [message, setMessage] = useState('');
  const [fix, setFix] = useState<Fix>('loading');
  const [phase, setPhase] = useState<Phase>('form');
  const [seconds, setSeconds] = useState(COUNTDOWN_SECONDS);
  const [result, setResult] = useState<SendResult | null>(null);
  const [errorKey, setErrorKey] = useState<'not_a_member' | 'too_many' | 'offline' | 'generic'>('generic');
  const progress = useRef(new Animated.Value(0)).current;
  const holding = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    getTrip(db, Number(tripId)).then((trip) => setTripUuid(trip ? dashUuid(trip.uuid) : null));
  }, [db, tripId]);

  // Position: the last known one at once, then a fresh one if it arrives in time.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!perm.granted) return active && setFix(null);
        const last = await Location.getLastKnownPositionAsync();
        if (active && last) setFix({ lat: last.coords.latitude, lng: last.coords.longitude });
        const now = await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 10000);
        if (!active) return;
        if (now) setFix({ lat: now.coords.latitude, lng: now.coords.longitude });
        else setFix((current) => (current === 'loading' ? null : current));
      } catch {
        if (active) setFix((current) => (current === 'loading' ? null : current));
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Countdown, then send.
  useEffect(() => {
    if (phase !== 'countdown') return;
    if (seconds <= 0) {
      void send();
      return;
    }
    const timer = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, seconds]);

  async function send() {
    if (!supabase || !tripUuid || !kind) return;
    setPhase('sending');
    try {
      const position = fix !== 'loading' && fix !== null ? fix : null;
      const res = await sendEmergency(supabase, { tripId: tripUuid, kind, message: message.trim(), lat: position?.lat ?? null, lng: position?.lng ?? null });
      Vibration.vibrate(300);
      setResult(res);
      setPhase('done');
    } catch (e) {
      setErrorKey(e instanceof SendFailure ? e.kind : 'generic');
      setPhase('error');
    }
  }

  function startHold() {
    if (!kind) return;
    progress.setValue(0);
    holding.current = Animated.timing(progress, { toValue: 1, duration: HOLD_MS, easing: Easing.linear, useNativeDriver: false });
    holding.current.start(({ finished }) => {
      if (finished) {
        Vibration.vibrate(200);
        setSeconds(COUNTDOWN_SECONDS);
        setPhase('countdown');
      }
    });
  }
  function endHold() {
    holding.current?.stop();
    progress.setValue(0);
  }
  const call = (number: string) => Linking.openURL(`tel:${number}`);

  const callButtons = (
    <View style={styles.callRow}>
      <Button label={t('emergency.call191')} icon="phone" variant="secondary" onPress={() => call(EMERGENCY_NUMBERS.police)} style={styles.callButton} />
      <Button label={t('emergency.call1669')} icon="phone" variant="secondary" onPress={() => call(EMERGENCY_NUMBERS.medical)} style={styles.callButton} />
    </View>
  );

  if (phase === 'done' && result) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <Stack.Screen options={{ title: t('emergency.title'), headerBackVisible: false }} />
        <View style={styles.doneIcon}>
          <Icon name="circle-check" size={40} color={colors.success} />
        </View>
        <Text style={styles.doneTitle}>{t('emergency.sent')}</Text>
        <Text style={styles.body}>{t('emergency.sentSummary', { sent: result.sent, members: result.members })}</Text>
        {result.noDevice > 0 && <Text style={styles.warn}>{t('emergency.noDeviceNote', { n: result.noDevice })}</Text>}
        <Text style={styles.muted}>{t('emergency.notGuaranteed')}</Text>
        {callButtons}
        <Button label={t('emergency.viewAlert')} onPress={() => router.replace({ pathname: '/emergency/[alertId]', params: { alertId: result.alertId } })} />
      </ScrollView>
    );
  }
  if (phase === 'error') {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <Stack.Screen options={{ title: t('emergency.title') }} />
        <View style={styles.doneIcon}>
          <Icon name="triangle-alert" size={40} color={colors.danger} />
        </View>
        <Text style={styles.warn}>{t(`emergency.err.${errorKey}` as 'emergency.err.generic')}</Text>
        {callButtons}
        <Button label={t('emergency.holdToSend')} variant="danger" onPress={() => setPhase('form')} />
      </ScrollView>
    );
  }
  if (phase === 'countdown' || phase === 'sending') {
    return (
      <View style={[styles.container, styles.center]}>
        <Stack.Screen options={{ title: t('emergency.title'), headerBackVisible: false }} />
        <Text style={styles.count}>{phase === 'sending' ? '…' : seconds}</Text>
        <Text style={styles.doneTitle}>{phase === 'sending' ? t('emergency.sending') : t('emergency.countdown', { n: seconds })}</Text>
        {phase === 'countdown' && <Button label={t('emergency.cancel')} variant="secondary" onPress={() => setPhase('form')} />}
        {callButtons}
      </View>
    );
  }
  const fill = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: t('emergency.title') }} />
      <View style={styles.notice}>
        <Icon name="circle-alert" size={20} color={colors.danger} />
        <Text style={styles.noticeText}>{t('emergency.disclaimer')}</Text>
      </View>
      {callButtons}
      <Text style={styles.label}>{t('emergency.whatHappened')}</Text>
      <View style={styles.kinds}>
        {EMERGENCY_KINDS.map((k) => (
          <Pressable key={k} onPress={() => setKind(k)} style={[styles.kind, kind === k && styles.kindOn]} accessibilityRole="radio" accessibilityState={{ selected: kind === k }}>
            <Text style={[styles.kindText, kind === k && styles.kindTextOn]}>{t(`emergency.kind.${k}` as 'emergency.kind.other')}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.label}>{t('emergency.messageLabel')}</Text>
      <TextInput style={styles.input} value={message} onChangeText={setMessage} maxLength={MESSAGE_MAX} multiline textAlignVertical="top" placeholderTextColor={colors.muted} />
      <Text style={styles.muted}>{fix === 'loading' ? t('emergency.locationGetting') : fix ? t('emergency.locationWith') : t('emergency.locationNone')}</Text>
      <Pressable
        onPressIn={startHold}
        onPressOut={endHold}
        disabled={!kind || !tripUuid}
        style={[styles.hold, (!kind || !tripUuid) && styles.holdOff]}
        accessibilityRole="button"
        accessibilityLabel={t('emergency.holdToSend')}
      >
        <Animated.View style={[styles.holdFill, { width: fill }]} />
        <View style={styles.holdContent}>
          <Icon name="siren" size={22} color="#fff" />
          <Text style={styles.holdText}>{kind ? t('emergency.holdToSend') : t('emergency.pickKind')}</Text>
        </View>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 40 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  notice: { flexDirection: 'row', gap: 10, backgroundColor: '#fdecea', borderRadius: radius.md, padding: 12 },
  noticeText: { flex: 1, fontSize: 13, lineHeight: 20, color: colors.ink },
  callRow: { flexDirection: 'row', gap: 8 },
  callButton: { flex: 1, paddingHorizontal: 4 },
  label: { fontSize: 13, fontWeight: '600', color: colors.primary, marginTop: 6 },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kind: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.surface },
  kindOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  kindText: { fontSize: 15, color: colors.primary },
  kindTextOn: { fontWeight: '600', color: colors.onAccent },
  input: { minHeight: 80, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 12, fontSize: 16, color: colors.ink },
  muted: { fontSize: 12, color: colors.muted },
  hold: { height: 64, borderRadius: radius.lg, backgroundColor: '#8e1c1c', overflow: 'hidden', justifyContent: 'center', marginTop: 8 },
  holdOff: { opacity: 0.45 },
  holdFill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.danger },
  holdContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  holdText: { color: '#fff', fontSize: 17, fontWeight: '700' },
  count: { fontSize: 88, fontWeight: '700', color: colors.danger },
  doneIcon: { alignItems: 'center' },
  doneTitle: { fontSize: 22, fontWeight: '700', color: colors.primary, textAlign: 'center' },
  body: { fontSize: 15, color: colors.ink, textAlign: 'center' },
  warn: { fontSize: 14, lineHeight: 21, color: colors.danger, textAlign: 'center' },
});
