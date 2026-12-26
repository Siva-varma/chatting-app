import { createServer } from 'node:http';
import type { Express } from 'express';
import type { Db } from 'mongodb';
import { type AppLimits, type AppVersions, createApp } from './app.js';
import type { VerifyToken } from './auth.js';
import { ConversationStore } from './conversations.js';
import { limitPerIp } from './limits.js';
import { PhotoStore } from './photos.js';
import { PushService, type SendPush } from './push.js';
import { Realtime } from './realtime.js';
import { SafetyStore } from './safety.js';
import { UserStore } from './users.js';

/** Has its own time limit: the driver can wait half a minute for a database that has frozen. */
function isReady(db: Db): Promise<boolean> {
  return Promise.race([
    db.command({ ping: 1 }).then(
      () => true,
      () => false,
    ),
    new Promise<boolean>((resolve) => setTimeout(resolve, 2000, false).unref()),
  ]);
}

/** Puts the whole server together. The caller starts it listening. */
export async function createService(options: {
  db: Db;
  verifyToken: VerifyToken;
  sendPush?: SendPush | undefined;
  deleteSignIn?: ((uid: string) => Promise<void>) | undefined;
  limits?: AppLimits & { perIpPerMinute?: number };
  trustProxyHops?: number;
  versions?: AppVersions;
}) {
  const { db, verifyToken } = options;
  const { perIpPerMinute = 1500, ...limits } = options.limits ?? {};
  const ipLimiter = limitPerIp(perIpPerMinute, options.trustProxyHops ?? 0);
  const users = new UserStore(db);
  const conversations = new ConversationStore(db);
  const safety = new SafetyStore(db);
  const photos = new PhotoStore(db);
  const push = new PushService(db, options.sendPush ?? null);
  for (const store of [users, conversations, safety, photos, push]) await store.createIndexes();

  let app: Express;
  const server = createServer((req, res) => app(req, res));
  // Longer than the host's proxy keeps idle connections, or it would sometimes use one we just closed.
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;
  server.requestTimeout = 60_000;
  const realtime = new Realtime({ server, users, conversations, verifyToken, ipLimiter });
  app = createApp({
    users,
    conversations,
    safety,
    photos,
    push,
    realtime,
    verifyToken,
    deleteSignIn: options.deleteSignIn,
    ipLimiter,
    isReady: () => isReady(db),
    versions: options.versions,
    ...limits,
  });
  return { server, app, users, conversations, realtime };
}
