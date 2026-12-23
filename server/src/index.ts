import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import { MongoClient } from 'mongodb';
import { loadConfig } from './config.js';
import type { SendPush } from './push.js';
import { createService } from './service.js';

const config = loadConfig();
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
  return tokens.filter(
    (_, i) => responses[i]?.error?.code === 'messaging/registration-token-not-registered',
  );
};

const mongo = await new MongoClient(config.MONGODB_URI).connect();
const { server, realtime } = await createService({
  db: mongo.db(config.MONGODB_DB),
  verifyToken: async (idToken) => (await auth.verifyIdToken(idToken)).uid,
  sendPush: serviceAccount ? sendPush : undefined,
  deleteSignIn: serviceAccount ? (uid) => auth.deleteUser(uid) : undefined,
});
if (!serviceAccount) {
  console.warn('FIREBASE_SERVICE_ACCOUNT is not set: notifications are off.');
}

server.listen(config.PORT, () => console.log(`Server listening on port ${config.PORT}`));

async function shutdown() {
  await realtime.close(); // Also closes the HTTP server.
  await mongo.close();
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
