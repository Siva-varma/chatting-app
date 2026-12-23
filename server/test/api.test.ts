import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { UNSEEN_LIFETIME_MS } from '../src/conversations.js';
import { createService } from '../src/service.js';

// Needs a running MongoDB. Each run uses its own throwaway database.
const mongo = new MongoClient(process.env.TEST_MONGODB_URI ?? 'mongodb://localhost:27017', {
  serverSelectionTimeoutMS: 5000,
});
const db = mongo.db(`ashlet_test_${randomUUID().slice(0, 8)}`);
// Stands in for Firebase: the token "token-alice" belongs to the user "alice".
const verifyToken = async (token: string) => {
  if (!token.startsWith('token-')) throw new Error('bad token');
  return token.slice('token-'.length);
};
let service: Awaited<ReturnType<typeof createService>>;
let app: typeof service.app;
let conversations: typeof service.conversations;
let users: typeof service.users;
const pushed: string[][] = [];
const deletedSignIns: string[] = [];
const as = (name: string) => ({ Authorization: `Bearer token-${name}` });

beforeAll(async () => {
  await mongo.connect();
  service = await createService({
    db,
    verifyToken,
    sendPush: async (tokens) => {
      pushed.push(tokens);
      return tokens.filter((token) => token.startsWith('gone'));
    },
    deleteSignIn: async (uid) => void deletedSignIns.push(uid),
  });
  ({ app, conversations, users } = service);
});
beforeEach(async () => {
  pushed.length = 0;
  const names = ['users', 'conversations', 'messages', 'blocks', 'reports', 'photos', 'devices'];
  for (const name of names) await db.collection(name).deleteMany({});
});
afterAll(async () => {
  await db.dropDatabase();
  await mongo.close();
});

describe('authentication', () => {
  it('rejects missing, malformed and invalid tokens', async () => {
    await request(app).get('/me').expect(401);
    await request(app).get('/me').set('Authorization', 'token-alice').expect(401);
    await request(app).get('/me').set('Authorization', 'Bearer nope').expect(401);
  });

  it('leaves the health check open', async () => {
    await request(app).get('/health').expect(200, { ok: true });
  });
});

describe('profile', () => {
  it('reports a missing profile, then creates and returns it', async () => {
    await request(app).get('/me').set(as('alice')).expect(404, { error: 'PROFILE_NOT_FOUND' });

    const profile = { username: 'alice_1', displayName: 'Alice', photoUrl: null };
    await request(app)
      .post('/me')
      .set(as('alice'))
      .send({ username: '  Alice_1 ', displayName: ' Alice ' })
      .expect(201, profile);
    await request(app).get('/me').set(as('alice')).expect(200, profile);
  });

  it('rejects a username someone else has, whatever its case', async () => {
    await request(app).post('/me').set(as('alice')).send({ username: 'sunny', displayName: 'A' });
    await request(app)
      .post('/me')
      .set(as('bob'))
      .send({ username: 'SUNNY', displayName: 'B' })
      .expect(409, { error: 'USERNAME_TAKEN' });
  });

  it('allows one profile per account', async () => {
    await request(app).post('/me').set(as('alice')).send({ username: 'first', displayName: 'A' });
    await request(app)
      .post('/me')
      .set(as('alice'))
      .send({ username: 'second', displayName: 'A' })
      .expect(409, { error: 'PROFILE_EXISTS' });
  });

  it('gives a username to only one of many simultaneous requests', async () => {
    const names = Array.from({ length: 10 }, (_, i) => `racer${i}`);
    const responses = await Promise.all(
      names.map((name) =>
        request(app).post('/me').set(as(name)).send({ username: 'wanted', displayName: name }),
      ),
    );
    expect(responses.filter((r) => r.status === 201)).toHaveLength(1);
    expect(responses.filter((r) => r.body.error === 'USERNAME_TAKEN')).toHaveLength(9);
  });

  it.each(['ab', '1abc', 'has space', 'dash-ed', 'a'.repeat(21), '', null, { $ne: null }])(
    'rejects the invalid username %j',
    async (username) => {
      await request(app)
        .post('/me')
        .set(as('alice'))
        .send({ username, displayName: 'Alice' })
        .expect(400, { error: 'INVALID_USERNAME' });
    },
  );

  it('rejects empty and overlong display names, and broken JSON', async () => {
    for (const displayName of ['   ', 'x'.repeat(41)]) {
      await request(app)
        .post('/me')
        .set(as('alice'))
        .send({ username: 'alice', displayName })
        .expect(400, { error: 'INVALID_DISPLAY_NAME' });
    }
    await request(app)
      .post('/me')
      .set(as('alice'))
      .set('Content-Type', 'application/json')
      .send('{oops')
      .expect(400, { error: 'BAD_REQUEST' });
  });
});

describe('username availability', () => {
  const check = (username: string) =>
    request(app).get(`/usernames/${username}/availability`).set(as('bob'));

  it('distinguishes free, taken, reserved and invalid names', async () => {
    await request(app).post('/me').set(as('alice')).send({ username: 'sunny', displayName: 'A' });
    await check('cloudy').expect(200, { available: true });
    await check('Sunny').expect(200, { available: false });
    await check('admin').expect(200, { available: false });
    await check('x').expect(400, { error: 'INVALID_USERNAME' });
  });

  it('is rate limited per account', async () => {
    const limits = { usernameChecksPerMinute: 2 };
    const { app: limited } = await createService({ db, verifyToken, limits });
    const hit = (name: string) =>
      request(limited).get('/usernames/cloudy/availability').set(as(name));
    await hit('bob').expect(200);
    await hit('bob').expect(200);
    await hit('bob').expect(429, { error: 'TOO_MANY_REQUESTS' });
    await hit('carol').expect(200);
  });
});

describe('chat requests', () => {
  const get = (name: string, path: string) => request(app).get(path).set(as(name));
  const post = (name: string, path: string, body: object = {}) =>
    request(app).post(path).set(as(name)).send(body);
  const send = (from: string, to: string, text = 'Hi there') =>
    post(from, '/requests', { username: to, text });
  const relation = async (me: string, other: string) =>
    (await get(me, `/users/${other}`).expect(200)).body.relation;
  const inbox = async (name: string) => (await get(name, '/requests').expect(200)).body;
  const chats = async (name: string) => (await get(name, '/chats').expect(200)).body;

  beforeEach(async () => {
    for (const name of ['alice', 'bob', 'carol']) {
      await post(name, '/me', { username: name, displayName: name.toUpperCase() }).expect(201);
    }
  });

  it('finds people by exact username only, without exposing private fields', async () => {
    const { body } = await get('alice', '/users/BOB').expect(200);
    expect(body).toEqual({ username: 'bob', displayName: 'BOB', photoUrl: null, relation: 'none' });
    await get('alice', '/users/bo').expect(404, { error: 'USER_NOT_FOUND' });
    expect(await relation('alice', 'alice')).toBe('self');
  });

  it('needs a profile', async () => {
    await get('stranger', '/users/bob').expect(403, { error: 'PROFILE_REQUIRED' });
    await send('stranger', 'bob').expect(403);
  });

  it('delivers a request and turns it into a chat once accepted', async () => {
    await send('alice', 'bob', '  Hello Bob ').expect(201, { relation: 'requested' });
    expect(await relation('alice', 'bob')).toBe('requested');
    expect(await relation('bob', 'alice')).toBe('incoming');
    expect(await chats('alice')).toMatchObject([{ status: 'requested', with: { username: 'bob' } }]);
    expect(await chats('bob')).toEqual([]);

    const [incoming] = await inbox('bob');
    expect(incoming).toMatchObject({ text: 'Hello Bob', from: { username: 'alice' } });
    expect(incoming.from).not.toHaveProperty('firebaseUid');

    await post('bob', `/requests/${incoming.id}/accept`).expect(200);
    expect(await inbox('bob')).toEqual([]);
    expect(await chats('alice')).toMatchObject([{ status: 'chatting' }]);
    expect(await chats('bob')).toMatchObject([{ status: 'chatting', with: { username: 'alice' } }]);
    await send('alice', 'bob').expect(409, { error: 'ALREADY_CHATTING' });
    // An accepted chat must never be deleted by the expiry index.
    expect(await db.collection('conversations').findOne({})).not.toHaveProperty('expiresAt');
  });

  it('hides a decline from the sender and deletes the message', async () => {
    await send('alice', 'bob').expect(201);
    const [incoming] = await inbox('bob');
    await post('bob', `/requests/${incoming.id}/decline`).expect(200);

    expect(await inbox('bob')).toEqual([]);
    expect(await db.collection('messages').countDocuments()).toBe(0);
    expect(await relation('alice', 'bob')).toBe('requested');
    expect(await chats('alice')).toMatchObject([{ status: 'requested' }]);
    await send('alice', 'bob').expect(409, { error: 'ALREADY_REQUESTED' });

    // the decliner can change their mind and ask Alice instead.
    expect(await relation('bob', 'alice')).toBe('none');
    await send('bob', 'alice').expect(201);
    expect(await inbox('alice')).toHaveLength(1);
  });

  it('lets only the recipient answer, and only once', async () => {
    await send('alice', 'bob').expect(201);
    const [{ id }] = await inbox('bob');
    await post('alice', `/requests/${id}/accept`).expect(404);
    await post('carol', `/requests/${id}/accept`).expect(404);
    await post('bob', '/requests/not-an-id/accept').expect(404);
    await post('bob', `/requests/${id}/accept`).expect(200);
    await post('bob', `/requests/${id}/decline`).expect(404, { error: 'REQUEST_NOT_FOUND' });
  });

  it('creates one conversation when both people ask at the same moment', async () => {
    const responses = await Promise.all([
      send('alice', 'bob'),
      send('bob', 'alice'),
      send('alice', 'bob'),
    ]);
    expect(responses.filter((r) => r.status === 201)).toHaveLength(1);
    expect(responses.filter((r) => r.status === 409)).toHaveLength(2);
    expect(await db.collection('conversations').countDocuments()).toBe(1);
    expect(await db.collection('messages').countDocuments()).toBe(1);
  });

  it('expires a request nobody accepts after 7 days', async () => {
    await send('alice', 'bob').expect(201);
    const [alice, bob] = await Promise.all([users.findByUid('alice'), users.findByUid('bob')]);
    const later = new Date(Date.now() + UNSEEN_LIFETIME_MS + 1000);
    expect(await conversations.incomingRequests(bob!._id, later)).toEqual([]);
    expect(await conversations.chats(alice!._id, later)).toEqual([]);
    expect(await conversations.relation(alice!._id, bob!._id, later)).toBe('none');
    expect(await conversations.request(alice!._id, bob!._id, 'Again', later)).toBe('SENT');
  });

  it('rejects empty and overlong messages, unknown people and yourself', async () => {
    await send('alice', 'bob', '   ').expect(400, { error: 'INVALID_TEXT' });
    await send('alice', 'bob', 'x'.repeat(301)).expect(400, { error: 'INVALID_TEXT' });
    await send('alice', 'nobody').expect(404, { error: 'USER_NOT_FOUND' });
    await send('alice', 'alice').expect(404, { error: 'USER_NOT_FOUND' });
  });
});
