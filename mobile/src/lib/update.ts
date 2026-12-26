import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { API_URL } from './api';

const CHECK_EVERY_MS = 60 * 60 * 1000;
const RETRY_AFTER_MS = 30_000;
const TIMEOUT_MS = 60_000;

/**
 * Returns the web address to update from if this version is too old to use, or null.
 * Throws if the server could not be asked.
 */
async function findUpdate(): Promise<string | null> {
  const mine = Constants.expoConfig?.android?.versionCode;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${API_URL}/config`, { signal: controller.signal });
    // Servers from before this check don't have the page, and answer with 401 or 404.
    if (response.status >= 400 && response.status < 500) return null;
    if (!response.ok) throw new Error(`Status ${response.status}`);
    const { minVersionCode, updateUrl } = (await response.json()) as Record<string, unknown>;
    if (typeof minVersionCode !== 'number' || !mine || mine >= minVersionCode) return null;
    return typeof updateUrl === 'string' && updateUrl.startsWith('https://')
      ? updateUrl
      : `${API_URL}/support`;
  } finally {
    clearTimeout(timer);
  }
}

/** Never holds up the app: until the server answers, this version counts as new enough. */
export function useRequiredUpdate(): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let checkedAt = 0;
    let busy = false;
    let stopped = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      if (busy || Date.now() - checkedAt < CHECK_EVERY_MS) return;
      busy = true;
      clearTimeout(again);
      try {
        const found = await findUpdate();
        checkedAt = Date.now();
        if (!stopped) setUrl(found);
      } catch {
        if (!stopped) again = setTimeout(() => void check(), RETRY_AFTER_MS);
      }
      busy = false;
    };
    void check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      stopped = true;
      clearTimeout(again);
      subscription.remove();
    };
  }, []);
  return url;
}
