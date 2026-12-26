import express, { type ErrorRequestHandler, type RequestHandler, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { ObjectId, type WithId } from 'mongodb';
import { z } from 'zod';
import { requireAuth, uidOf, type VerifyToken } from './auth.js';
import type { ConversationDoc, ConversationStore } from './conversations.js';
import { publicPages } from './pages.js';
import { isJpeg, type PhotoStore } from './photos.js';
import type { PushService } from './push.js';
import { type Realtime, toMessage } from './realtime.js';
import { REPORT_REASONS, type SafetyStore } from './safety.js';
import { isReserved, usernameSchema } from './username.js';
import type { UserDoc, UserStore } from './users.js';

const displayNameSchema = z.string().trim().min(1).max(40);
const createProfileSchema = z.object({
  username: usernameSchema,
  displayName: displayNameSchema,
});

const sendRequestSchema = z.object({
  username: usernameSchema,
  text: z.string().trim().min(1).max(300),
});

const objectId = z
  .string()
  .regex(/^[0-9a-f]{24}$/)
  .transform((id) => new ObjectId(id));

const sendMessageSchema = z.object({
  clientId: z.string().min(8).max(64),
  text: z.string().trim().min(1).max(2000),
});
const seenSchema = z.object({ ids: z.array(objectId).min(1).max(200) });
const reportSchema = z.object({
  username: usernameSchema,
  reason: z.enum(REPORT_REASONS),
  messageIds: z.array(objectId).max(20),
  block: z.boolean(),
});
const deviceSchema = z.object({ token: z.string().min(1).max(4096) });

function toProfile(user: UserDoc) {
  return { username: user.username, displayName: user.displayName, photoUrl: user.photoUrl };
}

/** The signed-in user's profile. Only for routes behind `requireProfile`. */
function meOf(res: Response): WithId<UserDoc> {
  return res.locals.me as WithId<UserDoc>;
}

export function createApp({
  users,
  conversations,
  safety,
  photos,
  push,
  realtime,
  verifyToken,
  deleteSignIn,
  usernameChecksPerMinute = 60,
  requestsPerHour = 30,
  messagesPerMinute = 120,
}: {
  users: UserStore;
  conversations: ConversationStore;
  safety: SafetyStore;
  photos: PhotoStore;
  push: PushService;
  realtime: Realtime;
  verifyToken: VerifyToken;
  /** Deletes the Firebase account, which holds the phone number and email. */
  deleteSignIn?: ((uid: string) => Promise<void>) | undefined;
  usernameChecksPerMinute?: number;
  requestsPerHour?: number;
  messagesPerMinute?: number;
}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Open, because image components can't send a sign-in token. The address itself can't be guessed.
  app.get('/photos/:id', async (req, res) => {
    const photo = await photos.get(req.params.id);
    if (!photo) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    res
      .type('image/jpeg')
      .set('X-Content-Type-Options', 'nosniff')
      .set('Cache-Control', 'private, max-age=86400')
      .send(photo);
  });

  app.use(publicPages());
  app.use(requireAuth(verifyToken));

  app.get('/me', async (_req, res) => {
    const user = await users.findByUid(uidOf(res));
    if (!user) {
      res.status(404).json({ error: 'PROFILE_NOT_FOUND' });
      return;
    }
    res.json(toProfile(user));
  });

  app.post('/me', async (req, res) => {
    const body = createProfileSchema.safeParse(req.body);
    if (!body.success) {
      const field = body.error.issues[0]?.path[0];
      const error = field === 'username' ? 'INVALID_USERNAME' : 'INVALID_DISPLAY_NAME';
      res.status(400).json({ error });
      return;
    }
    if (isReserved(body.data.username)) {
      res.status(409).json({ error: 'USERNAME_TAKEN' });
      return;
    }
    const result = await users.create({ firebaseUid: uidOf(res), ...body.data });
    if (!result.ok) {
      res.status(409).json({ error: result.reason });
      return;
    }
    res.status(201).json(toProfile(result.user));
  });

  const limitPerAccount = (windowMs: number, limit: number) =>
    rateLimit({
      windowMs,
      limit,
      keyGenerator: (_req, res) => uidOf(res),
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'TOO_MANY_REQUESTS' },
    });
  // Shared by every route that reveals whether a username exists, so none can be used to harvest them.
  const usernameLimiter = limitPerAccount(60_000, usernameChecksPerMinute);

  app.get('/usernames/:username/availability', usernameLimiter, async (req, res) => {
    const username = usernameSchema.safeParse(req.params.username);
    if (!username.success) {
      res.status(400).json({ error: 'INVALID_USERNAME' });
      return;
    }
    const taken = isReserved(username.data) || (await users.usernameExists(username.data));
    res.json({ available: !taken });
  });

  const requireProfile: RequestHandler = async (_req, res, next) => {
    const me = await users.findByUid(uidOf(res));
    if (!me) {
      res.status(403).json({ error: 'PROFILE_REQUIRED' });
      return;
    }
    res.locals.me = me;
    next();
  };
  // Everything below needs a finished profile.
  app.use(requireProfile);

  app.patch('/me', async (req, res) => {
    const displayName = displayNameSchema.safeParse(req.body?.displayName);
    if (!displayName.success) {
      res.status(400).json({ error: 'INVALID_DISPLAY_NAME' });
      return;
    }
    const me = meOf(res);
    await users.update(me._id, { displayName: displayName.data });
    res.json(toProfile({ ...me, displayName: displayName.data }));
  });

  app.put(
    '/me/photo',
    limitPerAccount(60 * 60_000, 20),
    express.raw({ type: 'image/jpeg', limit: '500kb' }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body) || !isJpeg(req.body)) {
        res.status(400).json({ error: 'INVALID_PHOTO' });
        return;
      }
      const me = meOf(res);
      const photoUrl = `/photos/${await photos.save(me._id, req.body)}`;
      await users.update(me._id, { photoUrl });
      res.json(toProfile({ ...me, photoUrl }));
    },
  );

  app.delete('/me/photo', async (_req, res) => {
    const me = meOf(res);
    await users.update(me._id, { photoUrl: null });
    await photos.remove(me._id);
    res.json(toProfile({ ...me, photoUrl: null }));
  });

  app.delete('/me', async (_req, res) => {
    const me = meOf(res);
    // The profile goes last: if anything before it fails, the person can simply try again.
    const others = await conversations.removeAll(me._id);
    await safety.removeAll(me._id);
    await push.removeAll(me._id);
    await photos.remove(me._id);
    await users.remove(me._id);
    realtime.disconnect(me._id);
    for (const other of others) realtime.emit(other, 'inbox');

    let signInDeleted = false;
    if (deleteSignIn) {
      try {
        await deleteSignIn(me.firebaseUid);
        signInDeleted = true;
      } catch (error) {
        console.error('Could not delete a sign-in account', error);
      }
    }
    res.json({ signInDeleted });
  });

  app.post('/devices', async (req, res) => {
    const body = deviceSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'BAD_REQUEST' });
      return;
    }
    await push.register(meOf(res)._id, body.data.token);
    res.json({ ok: true });
  });

  app.delete('/devices', async (req, res) => {
    const body = deviceSchema.safeParse(req.body);
    if (body.success) await push.unregister(meOf(res)._id, body.data.token);
    res.json({ ok: true });
  });

  app.get('/users/:username', usernameLimiter, async (req, res) => {
    const username = usernameSchema.safeParse(req.params.username);
    const user = username.success ? await users.findByUsername(username.data) : null;
    if (!user) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    const me = meOf(res);
    if (await safety.isBlocked(me._id, user._id)) {
      const mine = (await safety.blockedBy(me._id)).some((id) => id.equals(user._id));
      // Someone who has been blocked is not told so.
      if (mine) res.json({ ...toProfile(user), relation: 'blocked' });
      else res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    res.json({ ...toProfile(user), relation: await conversations.relation(me._id, user._id) });
  });

  app.post('/requests', limitPerAccount(60 * 60_000, requestsPerHour), async (req, res) => {
    const body = sendRequestSchema.safeParse(req.body);
    if (!body.success) {
      const field = body.error.issues[0]?.path[0];
      res.status(400).json({ error: field === 'text' ? 'INVALID_TEXT' : 'INVALID_USERNAME' });
      return;
    }
    const me = meOf(res);
    const to = await users.findByUsername(body.data.username);
    if (!to || to._id.equals(me._id) || (await safety.isBlocked(me._id, to._id))) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    const result = await conversations.request(me._id, to._id, body.data.text);
    if (result !== 'SENT') {
      res.status(409).json({ error: result });
      return;
    }
    res.status(201).json({ relation: 'requested' });
    realtime.emit(to._id, 'inbox');
    if (!realtime.isOnline(to._id)) await push.notify(to._id);
  });

  app.get('/requests', async (_req, res) => {
    const requests = await conversations.incomingRequests(meOf(res)._id);
    res.json(requests.map((request) => ({ ...request, from: toProfile(request.from) })));
  });

  app.post('/requests/:id/:answer', async (req, res, next) => {
    const { id, answer } = req.params;
    if (answer !== 'accept' && answer !== 'decline') {
      next();
      return;
    }
    const from = ObjectId.isValid(id)
      ? await conversations.answer(meOf(res)._id, new ObjectId(id), answer === 'accept')
      : null;
    if (!from) {
      res.status(404).json({ error: 'REQUEST_NOT_FOUND' });
      return;
    }
    // The sender is only told about a yes. A no must look the same as no answer.
    if (answer === 'accept') realtime.emit(from, 'inbox');
    res.json({ ok: true });
  });

  /** Everything sent to `me` counts as delivered once their phone loads it. */
  const markDelivered = async (me: ObjectId, chatId?: ObjectId) => {
    const delivered = await conversations.markDelivered(me, chatId);
    for (const id of new Set(delivered.map((message) => message.conversationId.toHexString()))) {
      const chat = await conversations.chat(me, id);
      if (chat) realtime.updated(chat, delivered.filter((m) => m.conversationId.equals(chat._id)));
    }
  };

  app.get('/chats', async (_req, res) => {
    const me = meOf(res);
    await markDelivered(me._id);
    const chats = await conversations.chats(me._id);
    res.json(
      chats.map((chat) => {
        // Only people who accepted each other can see when the other was last here.
        const connected = chat.status === 'chatting';
        return {
          ...chat,
          with: toProfile(chat.with),
          online: connected && realtime.isOnline(chat.with._id),
          lastSeenAt: connected ? chat.with.lastSeenAt : null,
        };
      }),
    );
  });

  const requireChat: RequestHandler<{ id: string }> = async (req, res, next) => {
    const chat = await conversations.chat(meOf(res)._id, req.params.id);
    if (!chat) {
      res.status(404).json({ error: 'CHAT_NOT_FOUND' });
      return;
    }
    res.locals.chat = chat;
    next();
  };
  const chatOf = (res: Response) => res.locals.chat as ConversationDoc;

  app.get('/chats/:id/messages', requireChat, async (req, res) => {
    const me = meOf(res);
    const before = objectId.optional().safeParse(req.query.before);
    if (!before.success) {
      res.status(400).json({ error: 'BAD_REQUEST' });
      return;
    }
    await markDelivered(me._id, chatOf(res)._id);
    const messages = await conversations.page(chatOf(res)._id, before.data);
    res.json(messages.map((message) => toMessage(message, me._id)));
  });

  app.post(
    '/chats/:id/messages',
    limitPerAccount(60_000, messagesPerMinute),
    requireChat,
    async (req, res) => {
      const body = sendMessageSchema.safeParse(req.body);
      if (!body.success) {
        res.status(400).json({ error: 'INVALID_TEXT' });
        return;
      }
      const me = meOf(res);
      const chat = chatOf(res);
      const { message, created } = await conversations.send(chat, me._id, body.data);
      res.status(created ? 201 : 200).json(toMessage(message, me._id));
      if (!created) return;

      const to = chat.participantIds.find((id) => !id.equals(me._id));
      if (!to) return;
      if (await realtime.deliver(to, message)) await markDelivered(to, chat._id);
      else await push.notify(to);
    },
  );

  app.post('/chats/:id/seen', requireChat, async (req, res) => {
    const body = seenSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'BAD_REQUEST' });
      return;
    }
    const me = meOf(res);
    const seen = await conversations.markSeen(me._id, chatOf(res)._id, body.data.ids);
    realtime.updated(chatOf(res), seen);
    res.json(seen.map((message) => toMessage(message, me._id)));
  });

  /** Blocking also deletes the chat for both people. */
  const block = async (me: ObjectId, other: ObjectId) => {
    await safety.block(me, other);
    await conversations.remove(me, other);
    realtime.emit(other, 'inbox');
    realtime.emit(me, 'inbox');
  };

  app.get('/blocks', async (_req, res) => {
    const blocked = await users.findByIds(await safety.blockedBy(meOf(res)._id));
    res.json(blocked.map(toProfile));
  });

  app.post('/users/:username/:action', usernameLimiter, async (req, res, next) => {
    const { username, action } = req.params;
    if (action !== 'block' && action !== 'unblock') {
      next();
      return;
    }
    const me = meOf(res);
    const other = await users.findByUsername(String(username));
    if (!other || other._id.equals(me._id)) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    if (action === 'block') await block(me._id, other._id);
    else await safety.unblock(me._id, other._id);
    res.json({ ok: true });
  });

  app.post('/reports', limitPerAccount(60 * 60_000, 20), async (req, res) => {
    const body = reportSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'BAD_REQUEST' });
      return;
    }
    const me = meOf(res);
    const reported = await users.findByUsername(body.data.username);
    if (!reported || reported._id.equals(me._id)) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    // Copied before blocking, which deletes the chat.
    const messages = await conversations.messagesFrom(me._id, reported._id, body.data.messageIds);
    await safety.report({ reporterId: me._id, reported, reason: body.data.reason, messages });
    if (body.data.block) await block(me._id, reported._id);
    res.status(201).json({ ok: true });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND' });
  });

  const onError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const status = typeof error?.status === 'number' ? error.status : 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST' });
  };
  app.use(onError);

  return app;
}
