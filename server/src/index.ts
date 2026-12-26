import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import { MongoClient } from 'mongodb';
import { loadConfig } from './config.js';
import { logError } from './log.js';
import type { SendPush } from './push.js';
import { createService } from './service.js';

process.on('unhandledRejection', (error) => logError('Unhandled rejection', error));
process.on('uncaughtException', (error) => {
  logError('Uncaught exception', error);
  process.exit(1);
});

function readConfig() {
  try {
    return loadConfig();
  } catch (error) {
    // Safe to print: it only names the variables.
    console.error((error as Error).message);
    process.exit(1);
  }
}
const config = readConfig();
const serviceAccount = config.FIREBASE_SERVICE_ACCOUNT;

// Verifying ID tokens needs only the project ID. The key is for notifications and deleting accounts.
const firebase = initializeApp({
  projectId: config.FIREBASE_PROJECT_ID,
  ...(serviceAccount ? { credential: cert(serviceAccount) } : {}),
});
const auth = getAuth(firebase);

/** Says nothing about who wrote or what: notifications show on the lock screen and pass through Google. */
const sendPush: SendPush = async (tokens) => {
  const { responses } = await getMessaging(firebase).sendEachForMulticast({
    tokens,
    notification: { title: 'Ashlet', body: 'You have something new' },
    android: {
      priority: 'high',
      collapseKey: 'new',
      notification: { channelId: 'messages', tag: 'new' },
    },
  });
  const gone = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
  ]);
  const isGone = (i: number) => gone.has(responses[i]?.error?.code ?? '');
  const failed = responses.find((response, i) => response.error && !isGone(i));
  if (failed) logError('Firebase refused a notification', failed.error);
  return tokens.filter((_, i) => isGone(i));
};

async function start() {
  const mongo = new MongoClient(config.MONGODB_URI, {
    maxPoolSize: 20,
    // Shorter than the app waits, so that people get an answer when the database is away.
    serverSelectionTimeoutMS: 10_000,
    connectTimeoutMS: 10_000,
    socketTimeoutMS: 12_000,
  });
  await mongo.connect();
  const { server, realtime } = await createService({
    db: mongo.db(config.MONGODB_DB),
    verifyToken: async (idToken) => (await auth.verifyIdToken(idToken)).uid,
    sendPush: serviceAccount ? sendPush : undefined,
    deleteSignIn: serviceAccount ? (uid) => auth.deleteUser(uid) : undefined,
    trustProxyHops: config.TRUST_PROXY_HOPS,
    versions: {
      minVersionCode: config.MIN_VERSION_CODE,
      latestVersionCode: config.LATEST_VERSION_CODE,
      updateUrl: config.PLAY_STORE_URL || undefined,
    },
  });
  if (!serviceAccount) {
    console.warn('FIREBASE_SERVICE_ACCOUNT is not set: notifications are off.');
  }
  server.listen(config.PORT, () => console.log(`Server listening on port ${config.PORT}`));

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    // The host kills the process after 30 seconds, so stop waiting for slow requests well before that.
    setTimeout(() => process.exit(1), 10_000).unref();
    await realtime.close(); // Also closes the HTTP server.
    await mongo.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

start().catch((error) => {
  logError('Could not start', error);
  process.exit(1);
});
