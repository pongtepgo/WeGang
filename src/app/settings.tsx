import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Card } from '@/components/ui';
import { getKv, setKv } from '@/db/repo';
import { useI18n, type LangPreference } from '@/i18n';
import { DEFAULT_QUALITY, KV_QUALITY, type QualityPreset } from '@/location/presets';
import { colors } from '@/theme';

const LANGUAGES: LangPreference[] = ['system', 'th', 'en'];
const QUALITIES: QualityPreset[] = ['saver', 'balanced', 'detailed'];

function Option({ label, desc, selected, onPress }: { label: string; desc?: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.option} accessibilityRole="radio" accessibilityState={{ selected }}>
      <View style={[styles.radio, selected && styles.radioOn]}>{selected && <View style={styles.radioDot} />}</View>
      <View style={styles.optionText}>
        <Text style={styles.optionLabel}>{label}</Text>
        {desc ? <Text style={styles.optionDesc}>{desc}</Text> : null}
      </View>
    </Pressable>
  );
}

export default function SettingsScreen() {
  const db = useSQLiteContext();
  const { t, preference, setPreference } = useI18n();
  const [quality, setQuality] = useState<QualityPreset>(DEFAULT_QUALITY);

  useEffect(() => {
    getKv(db, KV_QUALITY).then((v) => {
      if (v === 'saver' || v === 'balanced' || v === 'detailed') setQuality(v);
    });
  }, [db]);

  function chooseQuality(q: QualityPreset) {
    setQuality(q);
    setKv(db, KV_QUALITY, q);
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.section}>{t('settings.language')}</Text>
      <Card>
        {LANGUAGES.map((l) => (
          <Option key={l} label={t(`settings.language.${l}`)} selected={preference === l} onPress={() => setPreference(l)} />
        ))}
      </Card>

      <Text style={styles.section}>{t('settings.quality')}</Text>
      <Card>
        {QUALITIES.map((q) => (
          <Option
            key={q}
            label={t(`settings.quality.${q}`)}
            desc={t(`settings.quality.${q}.desc`)}
            selected={quality === q}
            onPress={() => chooseQuality(q)}
          />
        ))}
      </Card>

      <Text style={styles.section}>{t('settings.battery.title')}</Text>
      <Card style={styles.guide}>
        <Text style={styles.guideText}>{t('settings.battery.intro')}</Text>
        <Text style={styles.guideText}>1. {t('settings.battery.step1')}</Text>
        <Text style={styles.guideText}>2. {t('settings.battery.step2')}</Text>
        <Text style={styles.guideText}>3. {t('settings.battery.step3')}</Text>
        <Text style={styles.guideText}>4. {t('settings.battery.step4')}</Text>
      </Card>

      <Text style={styles.about}>{t('settings.about')}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 10, paddingBottom: 40 },
  section: { fontSize: 13, fontWeight: '800', color: colors.muted, marginTop: 10, textTransform: 'uppercase' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  optionText: { flex: 1 },
  optionLabel: { fontSize: 16, color: colors.ink, fontWeight: '600' },
  optionDesc: { fontSize: 12, color: colors.muted, marginTop: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  guide: { gap: 8 },
  guideText: { fontSize: 14, color: colors.ink, lineHeight: 20 },
  about: { textAlign: 'center', color: colors.muted, fontSize: 12, marginTop: 20 },
});
