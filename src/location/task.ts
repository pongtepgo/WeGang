// Registers the background location task. This file must be imported at the top of the
// root layout so the task exists before navigation runs (see Expo TaskManager docs).
import type * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { TRACKING_TASK } from './presets';
import { handleFixes } from './tracking';

export { TRACKING_TASK };

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TRACKING_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('[WeGang] tracking task error', error.message);
    return;
  }
  const locations = data?.locations;
  if (locations?.length) await handleFixes(locations);
});
