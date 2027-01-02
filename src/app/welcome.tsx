import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { useRef, useState } from 'react';
import { FlatList, Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/auth/AuthProvider';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { Button } from '@/components/ui';
import { setKv } from '@/db/repo';
import { useI18n } from '@/i18n';
import { legalUrl } from '@/lib/web-links';
import { brand, colors, radius } from '@/theme';
import type { IconName } from '@/theme/icon-glyphs';

/** Bump when the terms change in a way users must accept again. */
export const TERMS_VERSION = 'v1';

type Slide = { key: string; icon: IconName } | { key: 'intro'; icon?: undefined };
const SLIDES: Slide[] = [{ key: 'intro' }, { key: 'f1', icon: 'users' }, { key: 'f2', icon: 'shield-check' }, { key: 'f3', icon: 'camera' }];
const TERMS_MARK = '\u2039T\u203A';
const PRIVACY_MARK = '\u2039P\u203A';

export default function WelcomeScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const auth = useAuth();
  const { t, lang, setPreference } = useI18n();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState(false);
  const list = useRef<FlatList<Slide>>(null);

  async function finish() {
    await setKv(db, 'welcome_seen', '1');
    await setKv(db, 'terms_accepted', `${TERMS_VERSION}:${new Date().toISOString()}`);
    router.replace('/');
  }
  async function signIn() {
    setError(false);
    setSigningIn(true);
    try {
      const result = await auth.signInWithGoogle();
      if (result === 'signed-in') await finish();
    } catch {
      setError(true);
    } finally {
      setSigningIn(false);
    }
  }
  function onScrollEnd(e: NativeSyntheticEvent<NativeScrollEvent>) {
    setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  }
  function open(page: 'terms' | 'privacy') {
    const url = legalUrl(page, lang);
    if (url) WebBrowser.openBrowserAsync(url);
  }

  // The consent sentence has two links inside it: split it around the markers.
  const consent = t('welcome.consent', { terms: TERMS_MARK, privacy: PRIVACY_MARK }).split(new RegExp(`(${TERMS_MARK}|${PRIVACY_MARK})`));

  return (
    <View style={[styles.container, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }]}>
      <StatusBar style="light" />
      <View style={styles.topRow}>
        <View style={styles.langSwitch}>
          {(['th', 'en'] as const).map((code) => (
            <Pressable
              key={code}
              onPress={() => setPreference(code)}
              style={[styles.langOption, lang === code && styles.langOptionOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: lang === code }}
            >
              <Text style={[styles.langLabel, lang === code && styles.langLabelOn]}>{code === 'th' ? 'ไทย' : 'EN'}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={styles.logoWrap}>
        <View style={styles.logoCard}>
          <Image source={require('../../assets/images/logo.png')} style={styles.logo} resizeMode="contain" accessibilityLabel="WeGang" />
        </View>
      </View>
      <FlatList
        ref={list}
        data={SLIDES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(s) => s.key}
        onMomentumScrollEnd={onScrollEnd}
        style={styles.pager}
        renderItem={({ item }) => (
          <ScrollView style={{ width }} contentContainerStyle={styles.slide} showsVerticalScrollIndicator={false}>
            {item.key === 'intro' ? (
              <>
                <Text style={styles.title}>{t('welcome.title')}</Text>
                <Text style={styles.body}>{t('welcome.p1')}</Text>
                <Text style={styles.body}>{t('welcome.p2')}</Text>
                <Text style={styles.body}>{t('welcome.p3')}</Text>
                <Text style={styles.body}>
                  {t('welcome.p4a')}
                  <Text style={styles.highlight}>{t('welcome.p4b')}</Text>
                  {t('welcome.p4c')}
                </Text>
              </>
            ) : (
              <>
                <View style={styles.iconCircle}>
                  <Icon name={item.icon!} size={44} color={colors.onAccent} />
                </View>
                <Text style={styles.title}>{t(`welcome.${item.key}.title` as 'welcome.f1.title')}</Text>
                <Text style={styles.body}>{t(`welcome.${item.key}.body` as 'welcome.f1.body')}</Text>
              </>
            )}
          </ScrollView>
        )}
      />
      <View style={styles.dots}>
        {SLIDES.map((s, i) => (
          <View key={s.key} style={[styles.dot, i === index && styles.dotOn]} />
        ))}
      </View>
      <View style={styles.actions}>
        {error && <Text style={styles.error}>{t('welcome.signInFailed')}</Text>}
        {auth.configured && <Button label={t('welcome.signIn')} variant="accent" onPress={signIn} loading={signingIn} />}
        <Button label={t('welcome.start')} variant="light" onPress={finish} />
        <Text style={styles.consent}>
          {consent.map((part, i) =>
            part === TERMS_MARK ? (
              <Text key={i} style={styles.link} onPress={() => open('terms')}>
                {t('welcome.terms')}
              </Text>
            ) : part === PRIVACY_MARK ? (
              <Text key={i} style={styles.link} onPress={() => open('privacy')}>
                {t('welcome.privacy')}
              </Text>
            ) : (
              part
            )
          )}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: brand.navy },
  topRow: { alignItems: 'flex-end', paddingHorizontal: 20 },
  langSwitch: { flexDirection: 'row', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.5)', overflow: 'hidden' },
  langOption: { paddingHorizontal: 14, paddingVertical: 5 },
  langOptionOn: { backgroundColor: colors.accent },
  langLabel: { fontSize: 13, color: '#fff' },
  langLabelOn: { color: colors.onAccent, fontWeight: '600' },
  logoWrap: { alignItems: 'center' },
  // The logo has its own white background, so it sits on a white rounded card over the navy screen.
  logoCard: { width: 96, height: 96, borderRadius: radius.xl, backgroundColor: '#fff', overflow: 'hidden' },
  logo: { width: 96, height: 96 },
  pager: { flex: 1, marginTop: 16 },
  slide: { paddingHorizontal: 28, paddingTop: 8, paddingBottom: 16, gap: 12 },
  title: { fontSize: 26, lineHeight: 36, fontWeight: '700', color: '#fff', marginBottom: 4 },
  body: { fontSize: 15, lineHeight: 25, color: '#e6ebf2' },
  highlight: { color: colors.accent, fontWeight: '700' },
  iconCircle: { width: 88, height: 88, borderRadius: 44, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8, paddingVertical: 12 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.35)' },
  dotOn: { width: 24, backgroundColor: colors.accent },
  actions: { paddingHorizontal: 24, gap: 10 },
  error: { color: '#ffd9d9', fontSize: 13, textAlign: 'center' },
  consent: { fontSize: 12, lineHeight: 19, color: '#c9d2df', textAlign: 'center', marginTop: 4 },
  link: { color: colors.accent, textDecorationLine: 'underline' },
});
