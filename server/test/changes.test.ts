import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { MongoClient, ObjectId } from 'mongodb';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createService } from '../src/service.js';

const mongo = new MongoClient(process.env.TEST_MONGODB_URI ?? 'mongodb://localhost:27017', {
  serverSelectionTimeoutMS: 5000,
});
const db = mongo.db(`ashlet_test_${randomUUID().slice(0, 8)}`);
const messages = db.collection('messages');
type Service = Awaited<ReturnType<typeof createService>>;
let service: Service;
let url: string;
let pushes = 0;
const sockets: Socket[] = [];

const verifyToken = async (token: string) => token.slice('token-'.length);
const call = (method: 'get' | 'post' | 'put' | 'delete', name: string, path: string, on = service) =>
  request(on.app)[method](path).set('Authorization', `Bearer token-${name}`);
const send = (name: string, chat: string, body: object = {}) =>
  call('post', name, `/chats/${chat}/messages`).send({ clientId: randomUUID(), text: 'Hi', ...body });
const list = async (name: string, chat: string) =>
  (await call('get', name, `/chats/${chat}/messages`).expect(200)).body;
const summary = async (name: string) => (await call('get', name, '/chats').expect(200)).body[0];
const react = (name: string, chat: string, id: string, emoji: unknown = '🔥') =>
  call('put', name, `/chats/${chat}/messages/${id}/reaction`).send({ emoji });
const unreact = (name: string, chat: string, id: string) =>
  call('delete', name, `/chats/${chat}/messages/${id}/reaction`);
const unsend = (name: string, chat: string, id: string) =>
  call('delete', name, `/chats/${chat}/messages/${id}`);
const seen = (name: string, chat: string, id: string) =>
  call('post', name, `/chats/${chat}/seen`).send({ ids: [id] });
const uid = async (name: string) => (await service.users.findByUid(name))!._id;
const expire = (id: string) =>
  messages.updateOne({ _id: new ObjectId(id) }, { $set: { expiresAt: new Date(Date.now() - 1) } });
const GONE = { error: 'MESSAGE_NOT_FOUND' };

async function connected(from = 'alice', to = 'bob'): Promise<string> {
  await call('post', from, '/requests').send({ username: `${to}_1`, text: 'Hello' }).expect(201);
  const [incoming] = (await call('get', to, '/requests')).body;
  await call('post', to, `/requests/${incoming.id}/accept`).expect(200);
  return incoming.id;
}

async function listen(name: string) {
  const socket = io(url, { auth: { token: `token-${name}` }, transports: ['websocket'], forceNew: true });
  sockets.push(socket);
  const events: { event: string; data: any }[] = [];
  socket.onAny((event, data, ack) => {
    events.push({ event, data });
    if (typeof ack === 'function') ack();
  });
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return (event: string) => events.filter((e) => e.event === event).map((e) => e.data);
}

beforeAll(async () => {
  await mongo.connect();
  service = await createService({
    db,
    verifyToken,
    sendPush: async () => {
      pushes++;
      return [];
    },
    limits: { messageChangesPerMinute: 10_000 },
  });
  await new Promise<void>((resolve) => service.server.listen(0, resolve));
  url = `http://localhost:${(service.server.address() as AddressInfo).port}`;
});
beforeEach(async () => {
  for (const { name } of await db.listCollections().toArray()) {
    await db.collection(name).deleteMany({});
  }
  for (const name of ['alice', 'bob', 'carol']) {
    await call('post', name, '/me').send({ username: `${name}_1`, displayName: name }).expect(201);
  }
});
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.disconnect();
});
afterAll(async () => {
  await service.realtime.close();
  await db.dropDatabase();
  await mongo.close();
});

describe('older apps and older messages', () => {
  it('get the same message as before, with only new fields added', async () => {
    const chat = await connected();
    const { body } = await send('alice', chat).expect(201);
    expect(body).toEqual({
      id: expect.any(String),
      clientId: expect.any(String),
      mine: true,
      text: 'Hi',
      sentAt: expect.any(String),
      deliveredAt: null,
      seenAt: null,
      expiresAt: expect.any(String),
      replyTo: null,
      reactions: { mine: null, theirs: null },
      rev: 0,
    });
  });

  it('a message stored before the update can be delivered, seen and reacted to', async () => {
    const chat = await connected();
    const { id } = (await send('alice', chat)).body;
    await messages.updateMany({}, { $unset: { rev: '', replyTo: '', reactions: '' } });
    expect((await list('alice', chat))[0]).toMatchObject({ rev: 0, replyTo: null });
    expect((await list('bob', chat))[0]).toMatchObject({ rev: 1 });
    await messages.updateMany({}, { $unset: { rev: '' } });
    expect((await seen('bob', chat, id)).body[0]).toMatchObject({ rev: 1 });
    expect((await react('bob', chat, id)).body).toMatchObject({ rev: 2 });
  });
});

describe('replies', () => {
  it('carry only the ID of a live message in the same chat', async () => {
    const chat = await connected();
    const original = (await send('alice', chat, { text: 'Secret' })).body;
    const bob = await listen('bob');
    const reply = (await send('bob', chat, { replyTo: original.clientId }).expect(201)).body;
    expect(reply.replyTo).toBe(original.clientId);
    const own = (await send('alice', chat, { replyTo: original.clientId }).expect(201)).body;
    expect(own.replyTo).toBe(original.clientId);
    await expect.poll(() => bob('message')[0]?.message.replyTo).toBe(original.clientId);
    expect((await list('alice', chat))[1].replyTo).toBe(original.clientId);

    // The original goes, and nothing of it stays in the reply.
    await unsend('alice', chat, original.id).expect(200);
    expect(JSON.stringify(await messages.find().toArray())).not.toContain('Secret');
  });

  it('are sent without the reference when the original is not there', async () => {
    const chat = await connected();
    const other = await connected('carol', 'alice');
    const elsewhere = (await send('alice', other)).body.clientId;
    const expired = (await send('bob', chat)).body;
    await expire(expired.id);
    const unsent = (await send('bob', chat)).body;
    await unsend('bob', chat, unsent.id).expect(200);
    for (const replyTo of [elsewhere, expired.clientId, unsent.clientId, randomUUID(), null]) {
      expect((await send('alice', chat, { replyTo }).expect(201)).body.replyTo).toBeNull();
    }
    for (const replyTo of ['short', 'x'.repeat(65), { $ne: null }]) {
      await send('alice', chat, { replyTo }).expect(400);
    }
  });
});

describe('reactions', () => {
  it('show each person their own side, one per person, last one wins', async () => {
    const chat = await connected();
    const alice = await listen('alice');
    const bob = await listen('bob');
    const { id } = (await send('alice', chat)).body;
    await expect.poll(async () => (await list('alice', chat))[0].rev).toBe(1);

    await react('bob', chat, id, '😂').expect(200);
    const fromBob = (await react('bob', chat, id, '❤️').expect(200)).body;
    expect(fromBob).toMatchObject({ id, mine: false, reactions: { mine: '❤️', theirs: null }, rev: 3 });
    const fromAlice = (await react('alice', chat, id, '👍🏽').expect(200)).body;
    expect(fromAlice).toMatchObject({ mine: true, reactions: { mine: '👍🏽', theirs: '❤️' }, rev: 4 });

    const last = (events: any[]) => events.at(-1);
    await expect.poll(() => last(alice('updated'))).toEqual({ chatId: chat, messages: [fromAlice] });
    await expect
      .poll(() => last(bob('updated'))?.messages[0])
      .toMatchObject({ mine: false, reactions: { mine: '❤️', theirs: '👍🏽' }, rev: 4 });

    const removed = (await unreact('bob', chat, id).expect(200)).body;
    expect(removed).toMatchObject({ reactions: { mine: null, theirs: '👍🏽' }, rev: 5 });
    expect((await list('alice', chat))[0]).toMatchObject({ reactions: { mine: '👍🏽', theirs: null } });
  });

  it('change nothing else: no ticks, countdown, notification or place in the list', async () => {
    const chat = await connected();
    const sent = (await send('alice', chat)).body;
    await call('post', 'alice', '/devices').send({ token: 'alices-phone' });
    const before = await summary('alice');
    pushes = 0;
    const { body } = await react('bob', chat, sent.id).expect(200);
    expect(body).toMatchObject({ expiresAt: sent.expiresAt, seenAt: null, deliveredAt: null });
    expect(await summary('alice')).toEqual(before);
    expect(pushes).toBe(0);
  });

  it('do not count as a change when they are already like that', async () => {
    const chat = await connected();
    const { id } = (await send('alice', chat)).body;
    expect((await unreact('bob', chat, id).expect(200)).body.rev).toBe(0);
    await react('bob', chat, id);
    expect((await react('bob', chat, id).expect(200)).body.rev).toBe(1);
  });

  it('are exactly one emoji', async () => {
    const chat = await connected();
    const { id } = (await send('alice', chat)).body;
    for (const emoji of ['🔥', '❤️', '👨‍👩‍👧‍👦', '👩🏻‍❤️‍💋‍👩🏽', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '🇮🇳', '1️⃣']) {
      expect((await react('bob', chat, id, emoji).expect(200)).body.reactions.mine).toBe(emoji);
    }
    const wrong = ['', 'a', '1', '🔥🔥', '🔥 ', '🔥\n', ' 🔥', '🔥a', '\u200d', '🇮', '🔥\u0301', null, 5, ['🔥'], { $gt: '' }];
    for (const emoji of wrong) {
      await react('bob', chat, id, emoji).expect(400, { error: 'INVALID_EMOJI' });
    }
    expect((await list('bob', chat))[0].reactions.mine).toBe('1️⃣');
  });

  it('need a live message in an accepted chat of your own', async () => {
    const chat = await connected();
    const other = await connected('carol', 'alice');
    const { id } = (await send('alice', chat)).body;
    await react('carol', chat, id).expect(404, GONE);
    await react('carol', other, id).expect(404, GONE);
    await react('alice', other, id).expect(404, GONE);
    await react('alice', chat, new ObjectId().toHexString()).expect(404, GONE);
    await react('alice', chat, 'nonsense').expect(404, GONE);
    await expire(id);
    await react('bob', chat, id).expect(404, GONE);
    await unreact('bob', chat, id).expect(404, GONE);

    await call('post', 'carol', '/requests').send({ username: 'bob_1', text: 'Hey' }).expect(201);
    const [pending] = (await call('get', 'bob', '/requests')).body;
    await react('bob', pending.id, pending.messageId).expect(404, GONE);
    await unsend('carol', pending.id, pending.messageId).expect(404, GONE);
    expect(await messages.countDocuments({ reactions: { $exists: true } })).toBe(0);
  });
});

describe('unsending', () => {
  it('deletes the message for both people and tells them', async () => {
    const chat = await connected();
    const { id, clientId } = (await send('alice', chat, { text: 'Oops' })).body;
    await seen('bob', chat, id);
    await react('bob', chat, id);
    const alice = await listen('alice');
    const bob = await listen('bob');
    await unsend('alice', chat, id).expect(200, { ok: true });
    for (const events of [alice, bob]) {
      await expect.poll(() => events('removed')).toEqual([{ chatId: chat, ids: [id] }]);
      await expect.poll(() => events('inbox')).toHaveLength(1);
    }
    for (const name of ['alice', 'bob']) {
      expect((await list(name, chat)).map((m: any) => m.text)).toEqual(['Hello']);
    }
    // Only this is remembered, for a day.
    const left = await messages.findOne({ clientId });
    expect(left).toEqual({
      _id: new ObjectId(id),
      clientId,
      senderId: await uid('alice'),
      unsentFrom: new ObjectId(chat),
      expiresAt: expect.any(Date),
    });
    expect(left!.expiresAt - Date.now()).toBeGreaterThan(23 * 60 * 60 * 1000);
    expect(left!.expiresAt - Date.now()).toBeLessThanOrEqual(24 * 60 * 60 * 1000);

    // Again, for a lost reply: the same answer, and nobody is told twice.
    await unsend('alice', chat, id).expect(200, { ok: true });
    await react('bob', chat, id).expect(404, GONE);
    expect((await seen('bob', chat, id)).body).toEqual([]);
    expect(bob('removed')).toHaveLength(1);
  });

  it('is only for your own messages', async () => {
    const chat = await connected();
    const other = await connected('carol', 'alice');
    const { id } = (await send('alice', chat)).body;
    await unsend('bob', chat, id).expect(404, GONE);
    await unsend('carol', chat, id).expect(404, GONE);
    await unsend('alice', chat, 'nonsense').expect(404, GONE);
    // Not in that chat, which says no more than that it isn't there.
    await unsend('alice', other, id).expect(200, { ok: true });
    await unsend('carol', other, id).expect(200, { ok: true });
    expect((await list('bob', chat))[0].id).toBe(id);
    await expire(id);
    await unsend('alice', chat, id).expect(200, { ok: true });
  });

  it('puts the chat list back as it was', async () => {
    const chat = await connected();
    await seen('bob', chat, (await list('bob', chat))[0].id);
    const before = await summary('bob');
    const first = (await send('alice', chat)).body;
    const second = (await send('alice', chat)).body;
    expect(await summary('bob')).toMatchObject({ unread: 2, messages: 3, burnsAt: null });

    // Not the newest, so the chat stays where it is.
    await unsend('alice', chat, first.id);
    expect(await summary('bob')).toMatchObject({ unread: 1, lastMessageAt: second.sentAt });
    await unsend('alice', chat, second.id);
    expect(await summary('bob')).toEqual(before);

    const [hello] = await list('alice', chat);
    await unsend('alice', chat, hello.id).expect(200);
    expect(await summary('bob')).toMatchObject({ messages: 0, unread: 0, unseen: 0, burnsAt: null });
  });

  it('is not undone by a late retry', async () => {
    const chat = await connected();
    const clientId = randomUUID();
    const { id } = (await send('alice', chat, { clientId })).body;
    await unsend('alice', chat, id);
    const bob = await listen('bob');
    await send('alice', chat, { clientId }).expect(404, GONE);
    expect(await list('bob', chat)).toHaveLength(1);
    expect(bob('message')).toEqual([]);
    // Someone else's phone may use the same ID.
    await send('bob', chat, { clientId }).expect(201);
  });

  it('keeps the copy in a report', async () => {
    const chat = await connected();
    const { id } = (await send('alice', chat, { text: 'Nasty' })).body;
    const report = { username: 'alice_1', reason: 'harassment', messageIds: [id], block: false };
    await call('post', 'bob', '/reports').send(report).expect(201);
    await unsend('alice', chat, id).expect(200);
    await call('post', 'bob', '/reports').send(report).expect(201);
    const reports = await db.collection('reports').find().sort({ _id: 1 }).toArray();
    expect(reports.map((r) => r.messageCopies.length)).toEqual([1, 0]);
    expect(reports[0]!.messageCopies[0].text).toBe('Nasty');
  });

  it('leaves nothing behind after a block or a deleted account', async () => {
    for (const end of [
      () => call('post', 'bob', '/users/alice_1/block'),
      () => call('delete', 'bob', '/me'),
    ]) {
      const chat = await connected();
      const { id } = (await send('alice', chat)).body;
      await react('bob', chat, id);
      await unsend('alice', chat, (await send('alice', chat)).body.id).expect(200);
      expect(await messages.countDocuments()).toBe(3);
      await end().expect(200);
      expect(await messages.countDocuments()).toBe(0);
      await react('alice', chat, id).expect(404, GONE);
      await call('post', 'bob', '/users/alice_1/unblock');
    }
  });
});

describe('limits', () => {
  it('count reactions and unsent messages together', async () => {
    const limited = await createService({ db, verifyToken, limits: { messageChangesPerMinute: 2 } });
    const chat = await connected();
    const path = `/chats/${chat}/messages/${(await send('alice', chat)).body.id}`;
    await call('put', 'alice', `${path}/reaction`, limited).send({ emoji: '🔥' }).expect(200);
    await call('delete', 'alice', `${path}/reaction`, limited).expect(200);
    await call('delete', 'alice', path, limited).expect(429, { error: 'TOO_MANY_REQUESTS' });
    await call('put', 'bob', `${path}/reaction`, limited).send({ emoji: '🔥' }).expect(200);
    await limited.realtime.close();
  });
});

describe('races', () => {
  it('count every change of a message once', async () => {
    const chat = await connected();
    const { id } = (await send('alice', chat)).body;
    const emoji = ['😀', '😂', '🔥', '❤️', '👍'];
    const answers = await Promise.all([
      ...emoji.flatMap((e) => [react('alice', chat, id, e), react('bob', chat, id, e)]),
      seen('bob', chat, id),
      list('bob', chat),
      list('bob', chat),
    ]);
    const revs = answers.slice(0, 10).map((r: any) => r.body.rev);
    expect(new Set(revs).size).toBe(10);
    const [final] = await list('alice', chat);
    // Ten reactions, plus delivered and seen in one step or in two.
    expect([11, 12]).toContain(final.rev);
    expect(final.seenAt).not.toBeNull();
    expect(final.reactions.mine).toBeTruthy();
    expect(final.reactions.theirs).toBeTruthy();
  });

  it('never bring back a message that is unsent while something else happens to it', async () => {
    const chat = await connected();
    for (let i = 0; i < 15; i++) {
      const clientId = randomUUID();
      const { id } = (await send('alice', chat, { clientId })).body;
      const [gone, retry, reaction] = await Promise.all([
        unsend('alice', chat, id),
        send('alice', chat, { clientId }),
        react('bob', chat, id),
        seen('bob', chat, id),
        list('bob', chat),
      ]);
      expect(gone.status).toBe(200);
      expect([200, 404]).toContain(retry.status);
      expect([200, 404]).toContain(reaction.status);
      expect((await list('bob', chat)).map((m: any) => m.text)).toEqual(['Hello']);
    }
  });

  it('tell people once when a message is unsent twice at the same time', async () => {
    const chat = await connected();
    const { id } = (await send('alice', chat)).body;
    const bob = await listen('bob');
    const answers = await Promise.all([1, 2, 3].map(() => unsend('alice', chat, id)));
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200]);
    await expect.poll(() => bob('inbox').length).toBe(1);
    expect(bob('removed')).toHaveLength(1);
  });
});
