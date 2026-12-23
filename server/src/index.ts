import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { MongoClient } from 'mongodb';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { ConversationStore } from './conversations.js';
import { UserStore } from './users.js';

const config = loadConfig();

// Verifying ID tokens needs only the project ID, so no service account key is required.
const auth = getAuth(initializeApp({ projectId: config.FIREBASE_PROJECT_ID }));

const mongo = await new MongoClient(config.MONGODB_URI).connect();
const db = mongo.db(config.MONGODB_DB);
const users = new UserStore(db);
const conversations = new ConversationStore(db);
await users.createIndexes();
await conversations.createIndexes();

const app = createApp({
  users,
  conversations,
  verifyToken: async (idToken) => (await auth.verifyIdToken(idToken)).uid,
});

const server = app.listen(config.PORT, (error) => {
  if (error) throw error;
  console.log(`Server listening on port ${config.PORT}`);
});

function shutdown() {
  server.close(() => void mongo.close());
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
