import { getAuth, getIdToken } from '@react-native-firebase/auth';
import { io } from 'socket.io-client';

import { API_URL, type Message } from './api';

type Events = {
  connect: () => void;
  message: (data: { chatId: string; message: Message }, received: () => void) => void;
  updated: (data: { chatId: string; messages: Message[] }) => void;
  /** Messages that were unsent. */
  removed: (data: { chatId: string; ids: string[] }) => void;
  presence: (data: { chatId: string; online: boolean; lastSeenAt: string }) => void;
  typing: (data: { chatId: string }) => void;
  /** The list of chats or requests changed. */
  inbox: () => void;
};

/** The last token was refused, so the next attempt asks for a new one. */
let refused = false;
let refusals = 0;

const [, origin = API_URL, basePath = ''] = /^(https?:\/\/[^/]+)(.*)$/.exec(API_URL) ?? [];
const socket = io(origin, {
  path: `${basePath.replace(/\/$/, '')}/socket.io`,
  autoConnect: false,
  transports: ['websocket'],
  auth: (send) => {
    const user = getAuth().currentUser;
    if (!user) return send({});
    getIdToken(user, refused).then(
      (token) => send({ token }),
      () => send({}),
    );
  },
});

let wanted = false;
let retry: ReturnType<typeof setTimeout> | undefined;

// The library retries lost connections itself, but not ones the server refused or closed.
function retrySoon() {
  if (!wanted || socket.active) return;
  clearTimeout(retry);
  // Longer each time, so an account the server keeps refusing doesn't use up the battery.
  const wait = Math.min(60_000, 5000 * 2 ** refusals);
  retry = setTimeout(() => wanted && socket.connect(), wait);
}
socket.on('connect', () => {
  refused = false;
  refusals = 0;
});
socket.on('connect_error', () => {
  if (!socket.active) {
    refused = true;
    refusals++;
  }
  retrySoon();
});
socket.on('disconnect', retrySoon);
// This reply is what turns one tick into two on the sender's phone.
socket.on('message', (_data, received?: () => void) => received?.());

export function openLive(): void {
  wanted = true;
  refusals = 0;
  socket.connect();
}

export function closeLive(): void {
  wanted = false;
  clearTimeout(retry);
  socket.disconnect();
}

/** Returns a function that stops listening. */
export function onLive<E extends keyof Events>(event: E, listener: Events[E]): () => void {
  socket.on(event as string, listener as (...args: unknown[]) => void);
  return () => void socket.off(event as string, listener as (...args: unknown[]) => void);
}

export function sendTyping(chatId: string): void {
  if (socket.connected) socket.volatile.emit('typing', chatId);
}
