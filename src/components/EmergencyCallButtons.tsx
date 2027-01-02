import { Alert, Linking, StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui';
import { useI18n } from '@/i18n';
import { EMERGENCY_NUMBERS } from '@/lib/emergency';
import { dialString } from '@/lib/explore';

/** Opens the phone app for 191 or 1669, after the person confirms (a mistaken call to emergency services is costly). */
export function useEmergencyCall() {
  const { t } = useI18n();
  return (which: keyof typeof EMERGENCY_NUMBERS) => {
    const number = EMERGENCY_NUMBERS[which];
    const name = t(which === 'police' ? 'emergency.name.police' : 'emergency.name.medical');
    Alert.alert(t('emergency.callConfirmTitle', { number }), t('emergency.callConfirmBody', { number, name }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('emergency.callConfirmYes', { number }), style: 'destructive', onPress: () => Linking.openURL(`tel:${number}`) },
    ]);
  };
}

/** Any number (for example from Explore): asks first, then opens the phone app. */
export function useConfirmedCall() {
  const { t } = useI18n();
  return (number: string, name: string) => {
    const dial = dialString(number);
    if (!dial) return;
    Alert.alert(t('emergency.callConfirmTitle', { number }), t('emergency.callConfirmBody', { number, name }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('emergency.callConfirmYes', { number }), onPress: () => Linking.openURL(`tel:${dial}`) },
    ]);
  };
}

/** Two full-width buttons, one under the other, so the labels never get cut off. */
export function EmergencyCallButtons() {
  const { t } = useI18n();
  const call = useEmergencyCall();
  return (
    <View style={styles.column}>
      <Button label={t('emergency.call191')} icon="phone" variant="secondary" onPress={() => call('police')} />
      <Button label={t('emergency.call1669')} icon="phone" variant="secondary" onPress={() => call('medical')} />
    </View>
  );
}

const styles = StyleSheet.create({ column: { gap: 8 } });
