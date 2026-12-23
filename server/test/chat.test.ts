import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { type Db, MongoClient } from 'mongodb';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SEEN_LIFETIME_MS, UNSEEN_LIFETIME_MS } from '../src/conversations.js';
import { createService } from '../src/service.js';

const mongo = new MongoClient(process.env.TEST_MONGODB_URI ?? 'mongodb://localhost:27017', {
  serverSelectionTimeoutMS: 5000,
});
const db: Db = mongo.db(`ashlet_test_${randomUUID().slice(0, 8)}`);
let service: Awaited<ReturnType<typeof createService>>;
let url: string;
let pushed: string[][] = [];
let deletedSignIns: string[] = [];
const sockets: Socket[] = [];

const auth = (name: string) => ({ Authorization: `Bearer token-${name}` });
const get = (name: string, path: string) => request(service.app).get(path).set(auth(name));
const post = (name: string, path: string, body: object = {}) =>
  request(service.app).post(path).set(auth(name)).send(body);
const del = (name: string, path: string, body: object = {}) =>
  request(service.app).delete(path).set(auth(name)).send(body);

async function connect(name: string, options: { answers?: boolean } = {}) {
  const socket = io(url, { auth: { token: `token-${name}` }, transports: ['websocket'], forceNew: true });
  sockets.push(socket);
  const events: { event: string; data: any }[] = [];
  socket.onAny((event, data, ack) => {
    events.push({ event, data });
    if (options.answers !== false && typeof ack === 'function') ack();
  });
  await new Promise<void>((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
  });
  const find = (event: string, match = (_data: any) => true) =>
    expect
      .poll(() => events.find((e) => e.event === event && match(e.data))?.data, { timeout: 2000 })
      .toBeTruthy()
      .then(() => events.find((e) => e.event === event && match(e.data))?.data);
  return { socket, events, find };
}

/** Makes alice and bob connected, and returns the chat ID. */
async function connected(): Promise<string> {
  await post('alice', '/requests', { username: 'bob_1', text: 'Hello Bob' }).expect(201);
  const [incoming] = (await get('bob', '/requests').expect(200)).body;
  await post('bob', `/requests/${incoming.id}/accept`).expect(200);
  return incoming.id;
}
const send = (name: string, chat: string, text: string, clientId: string = randomUUID()) =>
  post(name, `/chats/${chat}/messages`, { clientId, text });
const texts = async (name: string, chat: string) =>
  (await get(name, `/chats/${chat}/messages`).expect(200)).body.map((m: any) => m.text);

beforeAll(async () => {
  await mongo.connect();
  service = await createService({
    db,
    verifyToken: async (token) => {
      if (!token.startsWith('token-')) throw new Error('bad token');
      return token.slice('token-'.length);
    },
    sendPush: async (tokens) => {
      pushed.push(tokens);
      return tokens.filter((token) => token.startsWith('gone'));
    },
    deleteSignIn: async (uid) => void deletedSignIns.push(uid),
  });
  await new Promise<void>((resolve) => service.server.listen(0, resolve));
  url = `http://localhost:${(service.server.address() as AddressInfo).port}`;
});
beforeEach(async () => {
  for (const { name } of await db.listCollections().toArray()) {
    await db.collection(name).deleteMany({});
  }
  pushed = [];
  deletedSignIns = [];
  for (const name of ['alice', 'bob', 'carol']) {
    await post(name, '/me', { username: `${name}_1`, displayName: name }).expect(201);
  }
});
afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.disconnect();
});
afterAll(async () => {
  await service.realtime.close();
  await db.dropDatabase();
  await mongo.close();
});

describe('messages', () => {
  it('sends live, with sent, delivered and seen ticks', async () => {
    const chat = await connected();
    const alice = await connect('alice');
    const bob = await connect('bob');

    const sent = (await send('alice', chat, ' Hi there ').expect(201)).body;
    expect(sent).toMatchObject({ mine: true, text: 'Hi there', deliveredAt: null, seenAt: null });

    const got = await bob.find('message');
    expect(got).toMatchObject({ chatId: chat, message: { id: sent.id, mine: false } });
    await alice.find('updated', (d) => d.messages.some((m: any) => m.id === sent.id && m.deliveredAt));

    await post('bob', `/chats/${chat}/seen`, { ids: [sent.id] }).expect(200);
    const seen = await alice.find('updated', (d) => d.messages.some((m: any) => m.seenAt));
    const message = seen.messages[0];
    expect(Date.parse(message.expiresAt) - Date.parse(message.seenAt)).toBe(SEEN_LIFETIME_MS);
    expect(pushed).toEqual([]);
  });

  it('keeps an unseen message for 7 days and a seen one for 24 hours', async () => {
    const chat = await connected();
    const { body } = await send('alice', chat, 'Tick');
    expect(Date.parse(body.expiresAt) - Date.parse(body.sentAt)).toBe(UNSEEN_LIFETIME_MS);

    const seenOnce = (await post('bob', `/chats/${chat}/seen`, { ids: [body.id] })).body[0];
    const seenAgain = (await post('bob', `/chats/${chat}/seen`, { ids: [body.id] })).body[0];
    expect(seenAgain.expiresAt).toBe(seenOnce.expiresAt);

    await db
      .collection('messages')
      .updateOne({ text: 'Tick' }, { $set: { expiresAt: new Date(Date.now() - 1) } });
    expect(await texts('alice', chat)).toEqual(['Hello Bob']);
    expect(await texts('bob', chat)).toEqual(['Hello Bob']);
  });

  it('does not let a sender start the countdown on their own message', async () => {
    const chat = await connected();
    const { body } = await send('alice', chat, 'Mine');
    expect((await post('alice', `/chats/${chat}/seen`, { ids: [body.id] })).body).toEqual([]);
    expect((await get('alice', `/chats/${chat}/messages`)).body[0].seenAt).toBeNull();
  });

  it('stores a message once when the phone sends it twice', async () => {
    const chat = await connected();
    const id = randomUUID();
    const [a, b] = await Promise.all([send('alice', chat, 'Once', id), send('alice', chat, 'Once', id)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.id).toBe(b.body.id);
    expect(await texts('bob', chat)).toEqual(['Once', 'Hello Bob']);
  });

  it('loads long chats in pages', async () => {
    const chat = await connected();
    for (let i = 0; i < 55; i++) await send('alice', chat, `m${i}`).expect(201);
    const first = (await get('bob', `/chats/${chat}/messages`)).body;
    const second = (await get('bob', `/chats/${chat}/messages?before=${first.at(-1).id}`)).body;
    expect(first).toHaveLength(50);
    expect(second.map((m: any) => m.text)).toEqual(['m4', 'm3', 'm2', 'm1', 'm0', 'Hello Bob']);
  });

  it('keeps other people out, and pending chats closed', async () => {
    const chat = await connected();
    const { body } = await send('alice', chat, 'Private');
    await get('carol', `/chats/${chat}/messages`).expect(404);
    await send('carol', chat, 'Let me in').expect(404);
    await post('carol', `/chats/${chat}/seen`, { ids: [body.id] }).expect(404);

    await post('carol', '/requests', { username: 'alice_1', text: 'Hey' }).expect(201);
    const [pending] = (await get('carol', '/chats')).body;
    expect(pending).toMatchObject({ status: 'requested', online: false, lastSeenAt: null });
    await send('carol', pending.id, 'More').expect(404);
    await send('alice', 'nonsense', 'x').expect(404);
    await send('alice', chat, '   ').expect(400);
    await send('alice', chat, 'x'.repeat(2001)).expect(400);
  });

  it('summarises each chat for the list', async () => {
    const chat = await connected();
    const { body } = await send('alice', chat, 'Two');
    expect((await get('bob', '/chats')).body[0]).toMatchObject({ unread: 2, burnsAt: null });
    expect((await get('alice', '/chats')).body[0]).toMatchObject({ unread: 0, unseen: 2 });

    const ids = (await get('bob', `/chats/${chat}/messages`)).body.map((m: any) => m.id);
    await post('bob', `/chats/${chat}/seen`, { ids });
    const [summary] = (await get('bob', '/chats')).body;
    expect(summary).toMatchObject({ unread: 0, messages: 2 });
    expect(Date.parse(summary.burnsAt)).toBeGreaterThan(Date.parse(body.sentAt));
  });
});

describe('live updates', () => {
  it('refuses a connection without a valid sign-in', async () => {
    await expect(connect('')).rejects.toThrow('UNAUTHENTICATED');
    await expect(connect('stranger')).rejects.toThrow('UNAUTHENTICATED');
  });

  it('shows online and typing only to the person in the chat', async () => {
    const chat = await connected();
    const alice = await connect('alice');
    const carol = await connect('carol');
    const bob = await connect('bob');
    await alice.find('presence', (d) => d.chatId === chat && d.online);
    expect((await get('alice', '/chats')).body[0].online).toBe(true);

    bob.socket.emit('typing', chat);
    await alice.find('typing', (d) => d.chatId === chat);
    carol.socket.emit('typing', chat);
    carol.socket.emit('typing', { not: 'an id' });

    bob.socket.disconnect();
    await alice.find('presence', (d) => d.chatId === chat && !d.online);
    expect(alice.events.filter((e) => e.event === 'typing')).toHaveLength(1);
    expect(carol.events).toEqual([]);
  });

  it('tells people about new and accepted requests, but never about declined ones', async () => {
    const alice = await connect('alice');
    const bob = await connect('bob');
    await post('alice', '/requests', { username: 'bob_1', text: 'Hi' });
    await bob.find('inbox');
    const [incoming] = (await get('bob', '/requests')).body;
    const waiting = (await get('alice', '/chats')).body;
    await post('bob', `/requests/${incoming.id}/decline`).expect(200);
    expect((await get('alice', '/chats')).body).toEqual(waiting);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(alice.events).toEqual([]);
  });
});

describe('notifications', () => {
  it('go only to people who are not in the app, and forget phones that are gone', async () => {
    const chat = await connected();
    await post('bob', '/devices', { token: 'bobs-phone' }).expect(200);
    await post('bob', '/devices', { token: 'gone-phone' }).expect(200);
    await send('alice', chat, 'One');
    await expect.poll(() => pushed.length).toBe(1);
    expect(pushed[0]!.sort()).toEqual(['bobs-phone', 'gone-phone']);

    await expect.poll(() => db.collection('devices').countDocuments()).toBe(1);
    await connect('bob');
    await send('alice', chat, 'Two');
    await expect
      .poll(async () => (await get('alice', `/chats/${chat}/messages`)).body[0].deliveredAt)
      .toBeTruthy();
    expect(pushed).toHaveLength(1);

    await del('bob', '/devices', { token: 'bobs-phone' }).expect(200);
    expect(await db.collection('devices').countDocuments()).toBe(0);
  });

  it('move with the phone when someone else signs in on it', async () => {
    const chat = await connected();
    await post('bob', '/devices', { token: 'shared' });
    await post('carol', '/devices', { token: 'shared' });
    await send('alice', chat, 'For Bob only');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(pushed).toEqual([]);
  });
});

describe('blocking and reporting', () => {
  it('deletes the chat and hides both people, until unblocked', async () => {
    const chat = await connected();
    const alice = await connect('alice');
    await post('bob', '/users/alice_1/block').expect(200);
    await alice.find('inbox');
    expect((await get('alice', '/chats')).body).toEqual([]);
    expect(await db.collection('messages').countDocuments()).toBe(0);
    await send('alice', chat, 'Hello?').expect(404);
    await get('alice', '/users/bob_1').expect(404);
    await post('alice', '/requests', { username: 'bob_1', text: 'Again' }).expect(404);

    expect((await get('bob', '/users/alice_1')).body.relation).toBe('blocked');
    expect((await get('bob', '/blocks')).body).toMatchObject([{ username: 'alice_1' }]);
    await post('bob', '/users/alice_1/unblock').expect(200);
    expect((await get('alice', '/users/bob_1')).body.relation).toBe('none');
  });

  it('keeps a copy of reported messages, but only ones that person really sent', async () => {
    const chat = await connected();
    const theirs = (await send('alice', chat, 'Nasty')).body.id;
    const own = (await send('bob', chat, 'My own words')).body.id;
    await post('bob', '/reports', {
      username: 'alice_1',
      reason: 'harassment',
      messageIds: [theirs, own],
      block: true,
    }).expect(201);
    const report = await db.collection('reports').findOne({});
    expect(report).toMatchObject({ reportedUsername: 'alice_1', messageCopies: [{ text: 'Nasty' }] });
    expect(report!.expiresAt - report!.createdAt).toBe(90 * 24 * 60 * 60 * 1000);
    expect((await get('bob', '/chats')).body).toEqual([]);
  });

  it('can report a request before accepting it', async () => {
    await post('alice', '/requests', { username: 'bob_1', text: 'Buy now' });
    const [incoming] = (await get('bob', '/requests')).body;
    await post('bob', '/reports', {
      username: 'alice_1',
      reason: 'spam',
      messageIds: [incoming.messageId],
      block: true,
    }).expect(201);
    expect(await db.collection('reports').findOne({})).toMatchObject({
      messageCopies: [{ text: 'Buy now' }],
    });
    expect((await get('bob', '/requests')).body).toEqual([]);
  });
});

describe('profile changes', () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const putPhoto = (name: string, data: Buffer) =>
    request(service.app).put('/me/photo').set(auth(name)).type('image/jpeg').send(data);

  it('changes the name and photo, and serves only the newest photo', async () => {
    await request(service.app).patch('/me').set(auth('alice')).send({ displayName: ' ' }).expect(400);
    await request(service.app).patch('/me').set(auth('alice')).send({ displayName: 'Al' }).expect(200);
    const first = (await putPhoto('alice', jpeg).expect(200)).body.photoUrl;
    const second = (await putPhoto('alice', jpeg).expect(200)).body.photoUrl;
    const photo = await request(service.app).get(second).expect(200).expect('Content-Type', /jpeg/);
    expect(photo.body).toEqual(jpeg);
    await request(service.app).get(first).expect(404);
    expect((await get('alice', '/me')).body).toMatchObject({ displayName: 'Al', photoUrl: second });

    await putPhoto('alice', Buffer.from('<script>')).expect(400);
    expect((await del('alice', '/me/photo').expect(200)).body.photoUrl).toBeNull();
    await request(service.app).get(second).expect(404);
  });

  it('deletes an account with everything in it', async () => {
    const chat = await connected();
    await send('bob', chat, 'Bye');
    await putPhoto('alice', jpeg);
    await post('alice', '/devices', { token: 'phone' });
    const bob = await connect('bob');
    await del('alice', '/me').expect(200, { signInDeleted: true });

    await bob.find('inbox');
    expect(deletedSignIns).toEqual(['alice']);
    expect((await get('bob', '/chats')).body).toEqual([]);
    for (const name of ['conversations', 'messages', 'photos', 'devices']) {
      expect(await db.collection(name).countDocuments(), name).toBe(0);
    }
    await get('alice', '/me').expect(404);
    await get('bob', '/users/alice_1').expect(404);
  });
});
