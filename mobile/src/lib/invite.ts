import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

import { API_URL } from './api';
import { cleanUsername, isValidUsername } from './username';

// An invite link opens the app on "Find" with a username filled in. It is kept until then, because
// a new person first has to sign in and pick a username of their own.

const KEY = 'invite';
const watchers = new Set<() => void>();

/** The username in `ashlet://i/<username>` or `https://…/i/<username>`, or null for other links. */
export function usernameFromLink(link: string): string | null {
  const encoded = /^(?:ashlet:\/\/\/?|https?:\/\/[^/]+\/|\/)i\/([^/?#]+)\/?(?:[?#].*)?$/.exec(link);
  if (!encoded) return null;
  try {
    const username = cleanUsername(decodeURIComponent(encoded[1]!));
    return isValidUsername(username) ? username : null;
  } catch {
    return null;
  }
}

/** Undefined until it has been read from the phone. */
let current: string | null | undefined;

export function setInvite(username: string | null): void {
  current = username;
  for (const watcher of watchers) watcher();
  if (username) SecureStore.setItem(KEY, username);
  else void SecureStore.deleteItemAsync(KEY);
}

function getInvite(): string | null {
  if (current === undefined) {
    const saved = SecureStore.getItem(KEY);
    current = saved && isValidUsername(saved) ? saved : null;
  }
  return current;
}

function subscribe(watcher: () => void) {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}

/** The username from the invite link that opened the app, or null. */
export function useInvite(): string | null {
  return useSyncExternalStore(subscribe, getInvite, getInvite);
}

export function inviteMessage(username: string): string {
  return `I’m @${username} on Ashlet. Messages there burn away 24 hours after they’re seen. ${API_URL}/i/${username}`;
}
