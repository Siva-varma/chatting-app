import { randomUUID } from 'node:crypto';
import { MongoClient } from 'mongodb';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { UserStore } from '../src/users.js';

// Needs a running MongoDB. Each run uses its own throwaway database.
const mongo = new MongoClient(process.env.TEST_MONGODB_URI ?? 'mongodb://localhost:27017', {
  serverSelectionTimeoutMS: 5000,
});
const db = mongo.db(`chatting_app_test_${randomUUID().slice(0, 8)}`);
const users = new UserStore(db);

// Stands in for Firebase: the token "token-alice" belongs to the user "alice".
const verifyToken = async (token: string) => {
  if (!token.startsWith('token-')) throw new Error('bad token');
  return token.slice('token-'.length);
};
const app = createApp({ users, verifyToken });
const as = (name: string) => ({ Authorization: `Bearer token-${name}` });

beforeAll(async () => {
  await mongo.connect();
  await users.createIndexes();
});
beforeEach(async () => {
  await db.collection('users').deleteMany({});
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
    const limited = createApp({ users, verifyToken, usernameChecksPerMinute: 2 });
    const hit = (name: string) =>
      request(limited).get('/usernames/cloudy/availability').set(as(name));
    await hit('bob').expect(200);
    await hit('bob').expect(200);
    await hit('bob').expect(429, { error: 'TOO_MANY_REQUESTS' });
    await hit('carol').expect(200);
  });
});
