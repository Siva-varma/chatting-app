import { useSyncExternalStore } from 'react';

import { ApiError, type Message, sendMessage, serverNow } from './api';
import { isTemporary } from './errors';
import { onLive } from './live';

// Messages on their way. They are kept here rather than on the chat screen, so leaving the screen
// doesn't lose them, and only in memory, so nothing is ever written to the phone.

export type Outgoing = { clientId: string; text: string; sentAt: string; failed: boolean };

type Result = { message: Message } | { gone: true };

const NONE: Outgoing[] = [];
/** Newest first, for each chat. */
const outgoing = new Map<string, Outgoing[]>();
/** One message at a time in each chat, so they arrive in the order they were written. */
const queues = new Map<string, Promise<void>>();
const watchers = new Set<() => void>();
const listeners = new Set<(chatId: string, result: Result) => void>();
/** Failed because of the connection, so they are tried again without a tap. */
const waiting = new Set<string>();
const RETRY_AFTER_MS = 8000;
let retry: ReturnType<typeof setTimeout> | undefined;
/** Goes up on log out, so a slow reply for an old account is ignored. */
let round = 0;

const newId = () =>
  Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join('');

function change(chatId: string, next: (before: Outgoing[]) => Outgoing[]) {
  const items = next(outgoing.get(chatId) ?? NONE);
  if (items.length > 0) outgoing.set(chatId, items);
  else outgoing.delete(chatId);
  for (const watcher of watchers) watcher();
}

/** Sending the same `clientId` twice is safe: the server keeps only one. */
function deliver(chatId: string, { clientId, text }: Outgoing) {
  const started = round;
  const send = async () => {
    if (started !== round) return;
    try {
      const message = await sendMessage(chatId, clientId, text);
      if (started !== round) return;
      for (const listener of listeners) listener(chatId, { message });
      change(chatId, (before) => before.filter((item) => item.clientId !== clientId));
    } catch (error) {
      if (started !== round) return;
      if (error instanceof ApiError && error.code === 'CHAT_NOT_FOUND') {
        for (const listener of listeners) listener(chatId, { gone: true });
        change(chatId, () => NONE);
        return;
      }
      if (isTemporary(error)) {
        waiting.add(clientId);
        clearTimeout(retry);
        retry = setTimeout(retryWaiting, RETRY_AFTER_MS);
      }
      change(chatId, (before) =>
        before.map((item) => (item.clientId === clientId ? { ...item, failed: true } : item)),
      );
    }
  };
  queues.set(chatId, (queues.get(chatId) ?? Promise.resolve()).then(send));
}

export function send(chatId: string, text: string): void {
  const sentAt = new Date(serverNow()).toISOString();
  const item = { clientId: newId(), text, sentAt, failed: false };
  change(chatId, (before) => [item, ...before]);
  deliver(chatId, item);
}

export function resend(chatId: string, item: Outgoing): void {
  waiting.delete(item.clientId);
  change(chatId, (before) =>
    before.map((o) => (o.clientId === item.clientId ? { ...o, failed: false } : o)),
  );
  deliver(chatId, item);
}

/** Quietly: a message only changes on the screen once it is sent. */
function retryWaiting() {
  for (const [chatId, items] of outgoing) {
    for (const item of [...items].reverse()) {
      if (waiting.delete(item.clientId)) deliver(chatId, item);
    }
  }
}
onLive('connect', retryWaiting);

/** Forgets everything, for when the account changes. */
export function clearOutbox(): void {
  round++;
  clearTimeout(retry);
  outgoing.clear();
  queues.clear();
  waiting.clear();
  for (const watcher of watchers) watcher();
}

/** Returns a function that stops listening. */
export function onSent(listener: (chatId: string, result: Result) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function subscribe(watcher: () => void) {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}

export function useOutgoing(chatId: string): Outgoing[] {
  return useSyncExternalStore(
    subscribe,
    () => outgoing.get(chatId) ?? NONE,
    () => NONE,
  );
}
