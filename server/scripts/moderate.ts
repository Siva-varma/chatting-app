import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { MongoClient } from 'mongodb';
import { loadConfig } from '../src/config.js';
import { moderate } from '../src/moderation.js';

// Whoever has the database address is a moderator: there is deliberately no web page for this.
const config = loadConfig();
const serviceAccount = config.FIREBASE_SERVICE_ACCOUNT;
const deleteSignIn = serviceAccount
  ? (uid: string) => getAuth(initializeApp({ credential: cert(serviceAccount) })).deleteUser(uid)
  : undefined;

const mongo = new MongoClient(config.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
try {
  console.log(await moderate(mongo.db(config.MONGODB_DB), process.argv.slice(2), deleteSignIn));
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await mongo.close();
}
