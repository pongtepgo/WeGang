import * as Location from 'expo-location';

export type QualityPreset = 'saver' | 'balanced' | 'detailed';

export const QUALITY_PRESETS: Record<
  QualityPreset,
  { accuracy: Location.Accuracy; timeInterval: number; distanceInterval: number }
> = {
  saver: { accuracy: Location.Accuracy.Balanced, timeInterval: 30000, distanceInterval: 50 },
  balanced: { accuracy: Location.Accuracy.High, timeInterval: 10000, distanceInterval: 15 },
  detailed: { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 3000, distanceInterval: 5 },
};

export const KV_QUALITY = 'quality';
export const DEFAULT_QUALITY: QualityPreset = 'balanced';

/** Fixes with a worse horizontal accuracy than this (meters) are dropped. */
export const MAX_ACCURACY_M = 80;

/** The one background location task. It serves recording and live sharing together (one notification). */
export const TRACKING_TASK = 'wegang-background-tracking';
