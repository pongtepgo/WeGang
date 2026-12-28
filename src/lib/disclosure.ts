// The only place that asks for background location. Google Play requires a prominent in-app
// disclosure BEFORE the system permission prompt, and the user must be able to say no.
// tests/sync/disclosure.mjs checks that nothing else in the app asks for it.
import * as Location from 'expo-location';
import { Alert } from 'react-native';
import type { StringKey } from '@/i18n/en';

type Translate = (key: StringKey) => string;

function askDisclosure(t: Translate): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      t('disclosure.title'),
      t('disclosure.body'),
      [
        { text: t('disclosure.decline'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('disclosure.accept'), onPress: () => resolve(true) },
      ],
      // Only the two buttons answer it: tapping outside or pressing back must not count as consent.
      { cancelable: false }
    );
  });
}

/**
 * Makes sure the app can use location while it is closed: asks for foreground location first (Android
 * needs that order), then shows the disclosure, and only if the user agrees, the system prompt.
 * Returns true when background location is granted. Declining is fine: the app then records
 * only while it is open.
 */
export async function requestBackgroundWithDisclosure(t: Translate): Promise<boolean> {
  let fg = await Location.getForegroundPermissionsAsync();
  if (fg.status !== 'granted') fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return false;

  const bg = await Location.getBackgroundPermissionsAsync();
  if (bg.status === 'granted') return true;
  // Android no longer shows the prompt (denied twice): nothing to ask, the user has to use system settings.
  if (!bg.canAskAgain) return false;

  if (!(await askDisclosure(t))) return false;
  const result = await Location.requestBackgroundPermissionsAsync();
  return result.status === 'granted';
}
