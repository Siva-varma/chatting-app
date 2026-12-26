import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { serverNow } from './api';

export const SEEN_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** The current server time, updated often enough for countdowns shown in minutes. */
export function useNow(everyMs = 10_000): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const update = () => setNow(serverNow());
    const timer = setInterval(update, everyMs);
    // Timers stand still in the background, so catch up at once: messages may have burned since.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [everyMs]);
  return now;
}

/** "23h", "5m" or "under 1m". */
export function timeLeft(until: string, now: number): string {
  const ms = Date.parse(until) - now;
  if (ms >= HOUR) return `${Math.floor(ms / HOUR)}h`;
  if (ms >= MINUTE) return `${Math.floor(ms / MINUTE)}m`;
  return 'under 1m';
}

export function shareLeft(until: string, now: number): number {
  return Math.min(1, Math.max(0, (Date.parse(until) - now) / SEEN_LIFETIME_MS));
}

export function clockTime(date: string): string {
  return new Date(date).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function lastSeen(date: string, now: number): string {
  const ms = now - Date.parse(date);
  if (ms < MINUTE) return 'Last here just now';
  if (ms < HOUR) return `Last here ${Math.floor(ms / MINUTE)}m ago`;
  if (ms < 24 * HOUR) return `Last here ${Math.floor(ms / HOUR)}h ago`;
  return `Last here ${Math.floor(ms / (24 * HOUR))}d ago`;
}
