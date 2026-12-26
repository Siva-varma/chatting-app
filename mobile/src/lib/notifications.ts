import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';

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

const CHANNEL = 'messages';
/** Remembers "Not now", so the question on the Chats screen is asked once. */
const ASKED_KEY = 'notifications-asked';

/** `blocked` means only the phone's own settings can turn them on. */
type Status = 'on' | 'off' | 'blocked';

async function getStatus(): Promise<Status> {
  const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
  if (!granted) return canAskAgain ? 'off' : 'blocked';
  // Android also lets people turn off just this kind of notification.
  const channel = await Notifications.getNotificationChannelAsync(CHANNEL);
  // eslint-disable-next-line import/namespace -- it exists; the rule can't see through the re-export
  return channel?.importance === Notifications.AndroidImportance.NONE ? 'blocked' : 'on';
}

/** Tells the server about this phone. Does nothing until the person has given permission. */
export async function registerForNotifications(): Promise<void> {
  try {
    // Without a channel, Android doesn't show the permission question.
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Messages and requests',
      // eslint-disable-next-line import/namespace -- it exists; the rule can't see through the re-export
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: brandCopper,
    });
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    const token = String((await Notifications.getDevicePushTokenAsync()).data);
    if (token === registered) return;
    await addDevice(token);
    registered = token;
  } catch (error) {
    // Without Google Play, the app still works.
    if (__DEV__) console.warn('Notifications are not available', error);
  }
}

function openPhoneSettings(): Promise<void> {
  const app = Constants.expoConfig?.android?.package;
  return Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [
    { key: 'android.provider.extra.APP_PACKAGE', value: app ?? '' },
  ]).catch(() => Linking.openSettings());
}

export function useNotifications() {
  /** Null until it is known. */
  const [status, setStatus] = useState<Status | null>(null);
  const [asked, setAsked] = useState(() => SecureStore.getItem(ASKED_KEY) !== null);

  const update = useCallback(async () => {
    setStatus(await getStatus().catch(() => null));
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it only sets state after a reply
    void update();
    // The person may be coming back from the phone's settings.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void update();
    });
    return () => subscription.remove();
  }, [update]);

  const dismiss = useCallback(() => {
    SecureStore.setItem(ASKED_KEY, 'yes');
    setAsked(true);
  }, []);

  /** Shows the phone's own question, or its settings when it no longer lets us ask. */
  const turnOn = useCallback(async () => {
    if (status === 'off') {
      await registerForNotifications();
      await Notifications.requestPermissionsAsync().catch(() => undefined);
      await registerForNotifications();
    } else await openPhoneSettings().catch(() => undefined);
    dismiss();
    await update();
  }, [status, dismiss, update]);

  return { status, asked, turnOn, dismiss, openPhoneSettings };
}

/** Calls `onTap` when the app was opened, or brought back, by tapping a notification. */
export function useNotificationTap(onTap: () => void): void {
  const response = Notifications.useLastNotificationResponse();
  const latest = useRef(onTap);
  useEffect(() => {
    latest.current = onTap;
  }, [onTap]);
  useEffect(() => {
    if (!response) return;
    // Otherwise the same tap would count again the next time these screens open.
    Notifications.clearLastNotificationResponse();
    latest.current();
  }, [response]);
}

export async function clearNotifications(): Promise<void> {
  await Notifications.dismissAllNotificationsAsync().catch(() => undefined);
}

/** Call before signing out, while the server still knows who this is. */
export async function stopNotifications(): Promise<void> {
  if (registered) {
    // A sleeping server must not keep the person waiting: the last step below is enough.
    const giveUp = new Promise<void>((resolve) => setTimeout(resolve, 4000));
    await Promise.race([removeDevice(registered).catch(() => undefined), giveUp]);
  }
  registered = null;
  // Makes the old token useless even if the server could not be reached.
  await Notifications.unregisterForNotificationsAsync().catch(() => undefined);
}
