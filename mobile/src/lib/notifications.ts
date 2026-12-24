import * as Notifications from 'expo-notifications';

import { addDevice, removeDevice } from './api';
import { brandCopper } from './theme';

let registered: string | null = null;

// Inside the app, the badge and the lists already show what is new.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: false,
    shouldShowList: false,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/** Asks for permission if needed. Without it, or without Google Play, the app still works. */
export async function setUpNotifications(): Promise<void> {
  try {
    await Notifications.setNotificationChannelAsync('messages', {
      name: 'Messages and requests',
      // eslint-disable-next-line import/namespace -- it exists; the rule can't see through the re-export
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: brandCopper,
    });
    if (!(await Notifications.requestPermissionsAsync()).granted) return;
    const token = String((await Notifications.getDevicePushTokenAsync()).data);
    if (token === registered) return;
    await addDevice(token);
    registered = token;
  } catch (error) {
    if (__DEV__) console.warn('Notifications are not available', error);
  }
}

export async function clearNotifications(): Promise<void> {
  await Notifications.dismissAllNotificationsAsync().catch(() => undefined);
}

/** Call before signing out, while the server still knows who this is. */
export async function stopNotifications(): Promise<void> {
  if (registered) await removeDevice(registered).catch(() => undefined);
  registered = null;
  // Makes the old token useless even if the server could not be reached.
  await Notifications.unregisterForNotificationsAsync().catch(() => undefined);
}
