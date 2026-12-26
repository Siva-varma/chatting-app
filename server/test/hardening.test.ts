import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { MongoClient, ObjectId } from 'mongodb';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { clientIp } from '../src/limits.js';
import { logError } from '../src/log.js';
import { moderate } from '../src/moderation.js';
import { SafetyStore } from '../src/safety.js';
import { createService } from '../src/service.js';

const mongoUrl = process.env.TEST_MONGODB_URI ?? 'mongodb://localhost:27017';
const mongo = new MongoClient(mongoUrl, { serverSelectionTimeoutMS: 5000 });
const db = mongo.db(`ashlet_test_${randomUUID().slice(0, 8)}`);
type Service = Awaited<ReturnType<typeof createService>>;
let service: Service;
let url: string;
let sendPush = async (_tokens: string[]): Promise<string[]> => [];
const deletedSignIns: string[] = [];
const sockets: Socket[] = [];

// "token-alice" belongs to "alice". "token-alice.<payload>" does too, and can carry an expiry time.
const verifyToken = async (token: string) => {
  if (!token.startsWith('token-')) throw new Error('bad token');
  return token.slice('token-'.length).split('.')[0]!;
};
const auth = (name: string) => ({ Authorization: `Bearer token-${name}` });
const get = (name: string, path: string, on = service) =>
  request(on.app).get(path).set(auth(name));
const post = (name: string, path: string, body: object = {}, on = service) =>
  request(on.app).post(path).set(auth(name)).send(body);
const uid = async (name: string) => (await service.users.findByUid(name))!._id;
const run = (...args: string[]) =>
  moderate(db, args, async (id) => void deletedSignIns.push(id));

function open(token: string, to = url) {
  const socket = io(to, { auth: { token }, transports: ['websocket'], forceNew: true });
  sockets.push(socket);
  return socket;
}
async function connect(name: string, token = `token-${name}`) {
  const socket = open(token);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}
async function connected(): Promise<string> {
  await post('alice', '/requests', { username: 'bob_1', text: 'Hello Bob' }).expect(201);
  const [incoming] = (await get('bob', '/requests')).body;
  await post('bob', `/requests/${incoming.id}/accept`).expect(200);
  return incoming.id;
}
const send = (name: string, chat: string, text = 'Hi') =>
  post(name, `/chats/${chat}/messages`, { clientId: randomUUID(), text });

beforeAll(async () => {
  await mongo.connect();
  service = await createService({
    db,
    verifyToken,
    sendPush: (tokens) => sendPush(tokens),
    deleteSignIn: async (id) => void deletedSignIns.push(id),
    versions: { minVersionCode: 3, latestVersionCode: 7 },
  });
  await new Promise<void>((resolve) => service.server.listen(0, resolve));
  url = `http://localhost:${(service.server.address() as AddressInfo).port}`;
});
beforeEach(async () => {
  for (const { name } of await db.listCollections().toArray()) {
    await db.collection(name).deleteMany({});
  }
  sendPush = async () => [];
  deletedSignIns.length = 0;
  for (const name of ['alice', 'bob', 'carol']) {
    await post(name, '/me', { username: `${name}_1`, displayName: name }).expect(201);
  }
});
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.disconnect();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await service.realtime.close();
  await db.dropDatabase();
  await mongo.close();
});

describe('open routes', () => {
  it('returns the app versions, cached, without signing in', async () => {
    const response = await request(service.app).get('/config');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ minVersionCode: 3, latestVersionCode: 7 });
    expect(response.headers['cache-control']).toBe('public, max-age=300');
  });

  it('reports a missing database only on the readiness check, and without details', async () => {
    await request(service.app).get('/health/ready').expect(200, { ok: true });
    vi.spyOn(db, 'command').mockRejectedValue(new Error('mongodb://secret@host'));
    await request(service.app).get('/health/ready').expect(503, { ok: false });
    await request(service.app).get('/health').expect(200, { ok: true });
    // A frozen database never answers at all.
    vi.spyOn(db, 'command').mockReturnValue(new Promise(() => undefined));
    await request(service.app).get('/health/ready').expect(503, { ok: false });
  });

  it('sets security headers and never lets replies be cached', async () => {
    const { headers } = await get('alice', '/me').expect(200);
    expect(headers).toMatchObject({
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    expect(headers['content-security-policy']).toContain("default-src 'none'");
    expect(headers).not.toHaveProperty('x-powered-by');
  });

  it('protects every other route', async () => {
    const id = new ObjectId().toHexString();
    const routes = [
      ['get', '/me'], ['post', '/me'], ['patch', '/me'], ['delete', '/me'],
      ['put', '/me/photo'], ['delete', '/me/photo'], ['post', '/devices'], ['delete', '/devices'],
      ['get', '/usernames/sunny/availability'], ['get', '/users/bob_1'], ['post', '/users/bob_1/block'],
      ['get', '/requests'], ['post', '/requests'], ['post', `/requests/${id}/accept`],
      ['get', '/chats'], ['get', `/chats/${id}/messages`], ['post', `/chats/${id}/messages`],
      ['put', `/chats/${id}/messages/${id}/reaction`], ['delete', `/chats/${id}/messages/${id}/reaction`],
      ['delete', `/chats/${id}/messages/${id}`], ['post', `/chats/${id}/seen`], ['get', '/blocks'], ['post', '/reports'],
    ] as const;
    for (const [method, path] of routes) {
      await request(service.app)[method](path).expect(401, { error: 'UNAUTHENTICATED' });
    }
  });
});

describe('limits', () => {
  it('finds the real address behind proxies, whatever the caller claims', () => {
    const req = (forwarded?: string) =>
      ({ headers: { 'x-forwarded-for': forwarded }, socket: { remoteAddress: '10.0.0.1' } }) as any;
    expect(clientIp(req(), 3)).toBe('10.0.0.1');
    expect(clientIp(req('1.1.1.1'), 0)).toBe('10.0.0.1');
    expect(clientIp(req('6.6.6.6, 1.1.1.1, 2.2.2.2, 3.3.3.3'), 3)).toBe('1.1.1.1');
  });

  it('are per address before sign-in, for the API and live connections together', async () => {
    const limited = await createService({
      db,
      verifyToken,
      trustProxyHops: 1,
      limits: { perIpPerMinute: 2 },
    });
    await new Promise<void>((resolve) => limited.server.listen(0, resolve));
    const from = (ip: string) =>
      request(limited.server).get('/me').set('X-Forwarded-For', `9.9.9.9, ${ip}`);
    await from('1.1.1.1').expect(401);
    await from('1.1.1.1').expect(401);
    await from('1.1.1.1').expect(429, { error: 'TOO_MANY_REQUESTS' });
    await from('2.2.2.2').expect(401);
    await request(limited.server).get('/health').set('X-Forwarded-For', '1.1.1.1').expect(200);

    const { port } = limited.server.address() as AddressInfo;
    const live = (ip: string) =>
      new Promise<string>((resolve) => {
        const socket = io(`http://localhost:${port}`, {
          auth: { token: 'token-alice' },
          transports: ['websocket'],
          forceNew: true,
          reconnection: false,
          extraHeaders: { 'X-Forwarded-For': ip },
        });
        sockets.push(socket);
        socket.once('connect', () => resolve('connected'));
        socket.once('connect_error', () => resolve('refused'));
      });
    expect(await live('1.1.1.1')).toBe('refused');
    expect(await live('3.3.3.3')).toBe('connected');
    await limited.realtime.close();
  });

  it('cover every route per account, and messages per day', async () => {
    const limited = await createService({
      db,
      verifyToken,
      limits: { perAccountPerMinute: 4, messagesPerDay: 1 },
    });
    const chat = await connected();
    const path = `/chats/${chat}/messages`;
    const message = () => ({ clientId: randomUUID(), text: 'Hi' });
    await post('alice', path, message(), limited).expect(201);
    await post('alice', path, message(), limited).expect(429, { error: 'TOO_MANY_REQUESTS' });
    await get('alice', '/me', limited).expect(200);
    await get('alice', '/me', limited).expect(200);
    await get('alice', '/me', limited).expect(429);
    await get('bob', '/me', limited).expect(200);
  });

  it('count a name tried while making a profile as a username check', async () => {
    const limited = await createService({ db, verifyToken, limits: { usernameChecksPerMinute: 1 } });
    const body = { username: 'alice_1', displayName: 'X' };
    await post('new', '/me', body, limited).expect(409);
    await post('new', '/me', body, limited).expect(429);
  });

  it('keep only the ten newest phones of a person', async () => {
    for (let i = 0; i < 12; i++) await post('bob', '/devices', { token: `phone-${i}` }).expect(200);
    const left = await db.collection('devices').find().toArray();
    expect(left).toHaveLength(10);
    expect(left.map((d) => String(d._id))).not.toContain('phone-0');
  });
});

describe('input', () => {
  it('treats operators and broken IDs as bad input, not as queries', async () => {
    const chat = await connected();
    await post('alice', '/requests', { username: { $ne: null }, text: 'x' }).expect(400);
    await post('alice', '/devices', { token: { $gt: '' } }).expect(400);
    await post('alice', `/chats/${chat}/seen`, { ids: [{ $ne: null }] }).expect(400);
    await get('alice', `/chats/${chat}/messages?before[$gt]=`).expect(200);
    await get('alice', `/chats/${chat}/messages?before=x`).expect(400);
    await get('alice', '/chats/%E0%A4%A/messages').expect(400, { error: 'BAD_REQUEST' });
    await post('alice', '/users/$ne/block').expect(404);
  });

  it('cleans names that could imitate someone else', async () => {
    const { body } = await request(service.app)
      .patch('/me')
      .set(auth('alice'))
      .send({ displayName: '\u202eecilA\n' })
      .expect(200);
    expect(body.displayName).toBe('ecilA');
    await request(service.app).patch('/me').set(auth('alice')).send({ displayName: '\u202e' }).expect(400);
  });

  it('refuses a message ID already used in another chat, without a server error', async () => {
    const chat = await connected();
    await post('carol', '/requests', { username: 'alice_1', text: 'Hey' }).expect(201);
    const [incoming] = (await get('alice', '/requests')).body;
    await post('alice', `/requests/${incoming.id}/accept`).expect(200);
    const message = { clientId: randomUUID(), text: 'Hi' };
    await post('alice', `/chats/${chat}/messages`, message).expect(201);
    await post('alice', `/chats/${incoming.id}/messages`, message).expect(400);
  });

  it('stores only the time someone confirmed being an adult, and does not need it', async () => {
    const profile = { username: 'dave_1', displayName: 'Dave' };
    await post('dave', '/me', { ...profile, adult: false }).expect(400, { error: 'BAD_REQUEST' });
    await post('dave', '/me', { ...profile, adult: true }).expect(201, { ...profile, photoUrl: null });
    const stored = await db.collection('users').findOne({ username: 'dave_1' });
    expect(stored!.adultConfirmedAt).toBeInstanceOf(Date);
    expect(stored).not.toHaveProperty('adult');
    expect(await db.collection('users').findOne({ username: 'bob_1' })).not.toHaveProperty(
      'adultConfirmedAt',
    );
  });
});

describe('blocks stay secret', () => {
  it('and look exactly like an account that does not exist', async () => {
    await post('bob', '/users/alice_1/block').expect(200);
    const missing = { error: 'USER_NOT_FOUND' };
    await get('alice', '/users/bob_1').expect(404, missing);
    await post('alice', '/users/bob_1/block').expect(404, missing);
    await post('alice', '/users/bob_1/unblock').expect(404, missing);
    await get('alice', '/usernames/bob_1/availability').expect(200, { available: true });
    await get('carol', '/usernames/bob_1/availability').expect(200, { available: false });
    // The person who blocked still sees it, even if they were blocked too.
    await get('bob', '/users/alice_1').expect(200);
  });

  it('undoes a request that crossed with a block', async () => {
    const alice = await uid('alice');
    const bob = await uid('bob');
    const real = SafetyStore.prototype.isBlocked;
    vi.spyOn(SafetyStore.prototype, 'isBlocked').mockImplementationOnce(async function (this: SafetyStore) {
      const before = await real.call(this, alice, bob);
      await this.block(bob, alice);
      return before;
    });
    await post('alice', '/requests', { username: 'bob_1', text: 'Hi' }).expect(404);
    expect(await db.collection('conversations').countDocuments()).toBe(0);
    expect(await db.collection('messages').countDocuments()).toBe(0);
  });
});

describe('races', () => {
  it('leaves no message behind when the chat is deleted while it is sent', async () => {
    const chat = (await service.conversations.chat(await uid('alice'), await connected()))!;
    await request(service.app).delete('/me').set(auth('bob')).expect(200);
    const input = { clientId: randomUUID(), text: 'Too late' };
    expect(await service.conversations.send(chat, await uid('alice'), input)).toBeNull();
    expect(await db.collection('messages').countDocuments()).toBe(0);
  });

  it('accepts a request once', async () => {
    await post('alice', '/requests', { username: 'bob_1', text: 'Hi' });
    const [{ id }] = (await get('bob', '/requests')).body;
    const answers = await Promise.all(
      ['accept', 'accept', 'decline'].map((answer) => post('bob', `/requests/${id}/${answer}`)),
    );
    expect(answers.map((r) => r.status).sort()).toEqual([200, 404, 404]);
  });

  it('keeps the photo the profile points to when two are uploaded at once', async () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
    await Promise.all(
      [1, 2, 3, 4].map(() =>
        request(service.app).put('/me/photo').set(auth('alice')).type('image/jpeg').send(jpeg).expect(200),
      ),
    );
    const { photoUrl } = (await get('alice', '/me')).body;
    await request(service.app).get(photoUrl).expect(200);
    expect(await db.collection('photos').countDocuments()).toBe(1);
  });
});

describe('messages', () => {
  it('marks a large backlog as delivered but only loads the newest', async () => {
    const chat = await service.conversations.chat(await uid('alice'), await connected());
    const alice = await uid('alice');
    for (let i = 0; i < 250; i++) {
      await service.conversations.send(chat!, alice, { clientId: randomUUID(), text: `m${i}` });
    }
    const changed = await service.conversations.markDelivered(await uid('bob'));
    expect(changed).toHaveLength(200);
    expect(changed[0]!.text).toBe('m249');
    expect(await db.collection('messages').countDocuments({ deliveredAt: null })).toBe(0);
  });

  it('are stored even when the notification fails', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    sendPush = async () => {
      throw new Error('token bobs-phone is bad');
    };
    const chat = await connected();
    await post('bob', '/devices', { token: 'bobs-phone' });
    await send('alice', chat, 'Still here').expect(201);
    await expect.poll(() => errors.mock.calls.length).toBe(1);
    expect(String(errors.mock.calls[0])).not.toContain('bobs-phone');
    expect((await get('bob', `/chats/${chat}/messages`)).body[0].text).toBe('Still here');
  });

  it('does not return a seen message that has expired', async () => {
    const chat = await connected();
    const { body } = await send('alice', chat);
    await post('bob', `/chats/${chat}/seen`, { ids: [body.id] });
    await db.collection('messages').updateOne({ text: 'Hi' }, { $set: { expiresAt: new Date(0) } });
    // MongoDB may remove it first, which looks the same.
    expect((await post('bob', `/chats/${chat}/seen`, { ids: [body.id] })).body).toEqual([]);
  });
});

describe('live connections', () => {
  it('end with the sign-in token, and come back by themselves with a new one', async () => {
    const exp = Date.now() / 1000 + 0.3;
    const payload = Buffer.from(JSON.stringify({ exp })).toString('base64url');
    const socket = await connect('alice', `token-alice.${payload}.x`);
    socket.auth = { token: 'token-alice' };
    const reason = await new Promise((resolve) => socket.once('disconnect', resolve));
    // The app only reconnects at once if it was not the server that ended the session.
    expect(reason).not.toBe('io server disconnect');
    await expect.poll(() => socket.connected, { timeout: 4000 }).toBe(true);
  });

  it('are limited to five per person, dropping the oldest', async () => {
    const all: Socket[] = [];
    for (let i = 0; i < 6; i++) all.push(await connect('alice'));
    await expect.poll(() => all[0]!.connected).toBe(false);
    expect(all.slice(1).every((socket) => socket.connected)).toBe(true);
  });

  it('pass on typing at most twice a second', async () => {
    const chat = await connected();
    const bob = await connect('bob');
    let typing = 0;
    bob.on('typing', () => typing++);
    const alice = await connect('alice');
    for (let i = 0; i < 20; i++) alice.emit('typing', chat);
    await expect.poll(() => typing).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(typing).toBe(1);
  });
});

describe('suspension', () => {
  it('stops the API, live connections and notifications, and can be undone', async () => {
    const chat = await connected();
    await post('carol', '/requests', { username: 'bob_1', text: 'Buy' }).expect(201);
    await post('alice', '/devices', { token: 'alices-phone' });
    const socket = await connect('alice');
    expect(await run('suspend', '@Alice_1')).toBe('Suspended.');
    expect(await run('suspend', 'carol_1')).toBe('Suspended.');

    const suspended = { error: 'ACCOUNT_SUSPENDED' };
    await get('alice', '/me').expect(403, suspended);
    await get('alice', '/chats').expect(403, suspended);
    await send('alice', chat).expect(403, suspended);
    await service.realtime.dropUnusable();
    await expect.poll(() => socket.connected).toBe(false);
    await expect(connect('alice')).rejects.toThrow('ACCOUNT_SUSPENDED');
    expect(await db.collection('devices').countDocuments()).toBe(0);

    await get('bob', '/users/alice_1').expect(404);
    expect((await get('bob', '/requests')).body).toEqual([]);
    const [seen] = (await get('bob', '/chats')).body;
    expect(seen.with).toEqual({ username: 'alice_1', displayName: 'alice', photoUrl: null });

    await run('unsuspend', 'alice_1');
    await get('alice', '/me').expect(200);
  });

  it('leaves everyone else connected', async () => {
    const socket = await connect('bob');
    await service.realtime.dropUnusable();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(socket.connected).toBe(true);
  });
});

describe('deleting an account', () => {
  const remove = (name: string) => request(service.app).delete('/me').set(auth(name));

  it('works without a profile, so the sign-in never gets stuck', async () => {
    await remove('stranger').expect(200, { signInDeleted: true });
    expect(deletedSignIns).toEqual(['stranger']);
    expect(await db.collection('users').countDocuments()).toBe(3);
  });

  it('works while suspended, and keeps reports about them, held or not', async () => {
    for (const reason of ['child_safety', 'spam']) {
      await post('bob', '/reports', { username: 'alice_1', reason, messageIds: [], block: false });
    }
    const held = await db.collection('reports').findOne({ reason: 'child_safety' });
    await run('hold', held!._id.toHexString());
    await run('suspend', 'alice_1');

    await remove('alice').expect(200, { signInDeleted: true });
    expect(deletedSignIns).toEqual(['alice']);
    expect(await db.collection('users').findOne({ username: 'alice_1' })).toBeNull();
    expect(await db.collection('reports').countDocuments()).toBe(2);
    const kept = await run('report', held!._id.toHexString());
    expect(kept).toContain('Reported account: deleted');
    expect(kept).toContain('ON HOLD');
  });
});

describe('moderation', () => {
  const report = async (by: string, reason: string, messageIds: string[] = []) =>
    post(by, '/reports', { username: 'alice_1', reason, messageIds, block: false }).expect(201);
  const reportId = async (reason: string) =>
    (await db.collection('reports').findOne({ reason }))!._id.toHexString();

  it('lists child safety first, shows messages safely, and resolves', async () => {
    const chat = await connected();
    const { body } = await send('alice', chat, 'Nasty \u001b[2J');
    await report('bob', 'spam', [body.id]);
    await report('bob', 'other');
    await report('carol', 'child_safety');
    const lines = (await run('reports')).split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe('Unresolved reports: 3');
    expect(lines[1]).toContain('child_safety');
    expect(lines[2]).toContain('spam');
    expect(lines[3]).toContain('other');

    const shown = await run('report', await reportId('spam'));
    expect(shown).toContain('Nasty');
    expect(shown).not.toContain('\u001b');
    expect(shown).toContain('Reported account: active');

    await run('resolve', await reportId('spam'));
    const left = await run('reports');
    expect(left).toContain('Unresolved reports: 2');
    expect(left).not.toContain('spam');
    expect(await run('reports', 'all')).toContain('spam');
  });

  it('never lets a report on hold expire, or its account be deleted', async () => {
    await report('bob', 'child_safety');
    const id = await reportId('child_safety');
    const stored = () => db.collection('reports').findOne({ _id: new ObjectId(id) });
    await run('hold', id);
    await run('resolve', id);
    // MongoDB's expiry index skips documents without the date.
    expect(await stored()).not.toHaveProperty('expiresAt');
    await expect(run('delete', 'alice_1', 'yes')).rejects.toThrow('on hold');

    await run('release', id);
    expect((await stored())!.expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(await stored()).not.toHaveProperty('heldAt');
  });

  it('deletes an account only when told twice', async () => {
    await connected();
    await expect(run('delete', 'alice_1')).rejects.toThrow('yes');
    await get('alice', '/me').expect(200);
    expect(await run('delete', 'alice_1', 'yes')).toBe('Deleted.');
    expect(deletedSignIns).toEqual(['alice']);
    await get('alice', '/me').expect(404);
    expect(await db.collection('messages').countDocuments()).toBe(0);
  });

  it('explains mistakes', async () => {
    await expect(run()).rejects.toThrow('Usage');
    await expect(run('report', 'nope')).rejects.toThrow('no report');
    await expect(run('suspend', 'nobody')).rejects.toThrow('no account');
  });
});

describe('logs', () => {
  it('are one line and never quote the error message', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    logError('Something failed', new Error('dup key: "alice"\nmongodb://user:pass@host'));
    const line = String(errors.mock.calls[0]![0]);
    expect(line).not.toMatch(/alice|mongodb:|\n/);
    expect(JSON.parse(line)).toMatchObject({ what: 'Something failed', name: 'Error' });
    logError('No error object');
  });
});

describe('settings', () => {
  const base = { MONGODB_URI: 'x', FIREBASE_PROJECT_ID: 'x' };
  it('have safe defaults, on Render and elsewhere', () => {
    expect(loadConfig(base)).toMatchObject({
      TRUST_PROXY_HOPS: 0,
      MIN_VERSION_CODE: 0,
      LATEST_VERSION_CODE: 0,
    });
    expect(loadConfig({ ...base, RENDER: 'true' }).TRUST_PROXY_HOPS).toBe(3);
    expect(loadConfig({ ...base, RENDER: 'true', TRUST_PROXY_HOPS: '' }).TRUST_PROXY_HOPS).toBe(3);
    expect(loadConfig({ ...base, RENDER: 'true', TRUST_PROXY_HOPS: '1' }).TRUST_PROXY_HOPS).toBe(1);
  });
});
