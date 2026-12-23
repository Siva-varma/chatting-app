import { createServer } from 'node:http';
import type { Express } from 'express';
import type { Db } from 'mongodb';
import { createApp } from './app.js';
import type { VerifyToken } from './auth.js';
import { ConversationStore } from './conversations.js';
import { PhotoStore } from './photos.js';
import { PushService, type SendPush } from './push.js';
import { Realtime } from './realtime.js';
import { SafetyStore } from './safety.js';
import { UserStore } from './users.js';

/** Puts the whole server together. The caller starts it listening. */
export async function createService(options: {
  db: Db;
  verifyToken: VerifyToken;
  sendPush?: SendPush | undefined;
  deleteSignIn?: ((uid: string) => Promise<void>) | undefined;
  limits?: { usernameChecksPerMinute?: number; requestsPerHour?: number };
}) {
  const { db, verifyToken } = options;
  const users = new UserStore(db);
  const conversations = new ConversationStore(db);
  const safety = new SafetyStore(db);
  const photos = new PhotoStore(db);
  const push = new PushService(db, options.sendPush ?? null);
  for (const store of [users, conversations, safety, photos, push]) await store.createIndexes();

  let app: Express;
  const server = createServer((req, res) => app(req, res));
  const realtime = new Realtime({ server, users, conversations, verifyToken });
  app = createApp({
    users,
    conversations,
    safety,
    photos,
    push,
    realtime,
    verifyToken,
    deleteSignIn: options.deleteSignIn,
    ...options.limits,
  });
  return { server, app, users, conversations, realtime };
}
