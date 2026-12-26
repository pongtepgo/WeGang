// Registers the background location task. This file must be imported at the top of the
// root layout so the task exists before navigation runs (see Expo TaskManager docs).
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { appendLocations } from './store';

export const TRACKING_TASK = 'wegang-background-tracking';

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TRACKING_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('[WeGang] tracking task error', error.message);
    return;
  }
  const locations = data?.locations;
  if (locations?.length) {
    try {
      await appendLocations(locations);
    } catch (e) {
      console.warn('[WeGang] failed to store locations', e);
    }
  }
});
