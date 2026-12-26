import { useSyncExternalStore } from 'react';

import { ApiError, getMessages, type Message, sendMessage, serverNow, unsendMessage } from './api';
import { isTemporary } from './errors';
import { onLive } from './live';

// Messages on their way. They are kept here rather than on the chat screen, so leaving the screen
// doesn't lose them, and only in memory, so nothing is ever written to the phone.

export type Outgoing = {
  clientId: string;
  text: string;
  sentAt: string;
  failed: boolean;
  /** The `clientId` of the message it answers. */
  replyTo?: string;
};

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
/** Deleted here, but not known yet to be missing on the server: the chat of each `clientId`. */
const deleted = new Map<string, string>();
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
function deliver(chatId: string, { clientId, text, replyTo }: Outgoing) {
  const started = round;
  const wanted = () => outgoing.get(chatId)?.some((item) => item.clientId === clientId) ?? false;
  const drop = () =>
    change(chatId, (before) => before.filter((item) => item.clientId !== clientId));
  const send = async () => {
    if (started !== round || !wanted()) return;
    try {
      const message = await sendMessage(chatId, { clientId, text, replyTo });
      if (started !== round) return;
      if (!wanted()) {
        // Deleted here while it was on its way. If it can't be taken back, it has to be shown.
        const unsent = await unsendMessage(chatId, message.id).then(
          () => true,
          () => false,
        );
        if (unsent || started !== round) return;
      }
      for (const listener of listeners) listener(chatId, { message });
      drop();
    } catch (error) {
      if (started !== round || !wanted()) return;
      if (error instanceof ApiError && error.code === 'CHAT_NOT_FOUND') {
        for (const listener of listeners) listener(chatId, { gone: true });
        change(chatId, () => NONE);
        return;
      }
      if (error instanceof ApiError && error.code === 'MESSAGE_NOT_FOUND') {
        // It did arrive before, and was unsent since. That is what the person wanted.
        drop();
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

export function send(chatId: string, text: string, replyTo?: string): void {
  const sentAt = new Date(serverNow()).toISOString();
  const item = { clientId: newId(), text, sentAt, failed: false, replyTo };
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

/** Deletes a message that was not sent. */
export function discard(chatId: string, clientId: string): void {
  waiting.delete(clientId);
  change(chatId, (before) => before.filter((item) => item.clientId !== clientId));
  deleted.set(clientId, chatId);
  void takeBack();
}

/** A failed message may have arrived with only the answer lost. Then it has to be unsent. */
async function takeBack() {
  for (const [clientId, chatId] of deleted) {
    try {
      const page = await getMessages(chatId);
      const arrived = page.find((message) => message.mine && message.clientId === clientId);
      if (arrived) await unsendMessage(chatId, arrived.id);
      deleted.delete(clientId);
    } catch (error) {
      // Without a connection it is tried again once there is one.
      if (!isTemporary(error)) deleted.delete(clientId);
    }
  }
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
onLive('connect', () => void takeBack());

/** Forgets everything, for when the account changes. */
export function clearOutbox(): void {
  round++;
  clearTimeout(retry);
  outgoing.clear();
  queues.clear();
  waiting.clear();
  deleted.clear();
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
