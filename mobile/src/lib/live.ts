import { getAuth, getIdToken } from '@react-native-firebase/auth';
import { io } from 'socket.io-client';

import { API_URL, type Message } from './api';

type Events = {
  connect: () => void;
  message: (data: { chatId: string; message: Message }, received: () => void) => void;
  updated: (data: { chatId: string; messages: Message[] }) => void;
  presence: (data: { chatId: string; online: boolean; lastSeenAt: string }) => void;
  typing: (data: { chatId: string }) => void;
  /** The list of chats or requests changed. */
  inbox: () => void;
};

const [, origin = API_URL, basePath = ''] = /^(https?:\/\/[^/]+)(.*)$/.exec(API_URL) ?? [];
const socket = io(origin, {
  path: `${basePath.replace(/\/$/, '')}/socket.io`,
  autoConnect: false,
  transports: ['websocket'],
  auth: (send) => {
    const user = getAuth().currentUser;
    if (!user) return send({});
    getIdToken(user).then(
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
  retry = setTimeout(() => wanted && socket.connect(), 5000);
}
socket.on('connect_error', retrySoon);
socket.on('disconnect', retrySoon);
// This reply is what turns one tick into two on the sender's phone.
socket.on('message', (_data, received?: () => void) => received?.());

export function openLive(): void {
  wanted = true;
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
