import express, { type ErrorRequestHandler, type RequestHandler, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { ObjectId, type WithId } from 'mongodb';
import { z } from 'zod';
import { removeAccount, type Stores } from './accounts.js';
import { requireAuth, uidOf, type VerifyToken } from './auth.js';
import type { ConversationDoc } from './conversations.js';
import type { IpLimiter } from './limits.js';
import { logError } from './log.js';
import { publicPages } from './pages.js';
import { isJpeg } from './photos.js';
import { type Realtime, toMessage } from './realtime.js';
import { REPORT_REASONS } from './safety.js';
import { isReserved, usernameSchema } from './username.js';
import type { UserDoc } from './users.js';

// Line breaks and marks that reverse the text direction could make a name imitate the app or someone else.
const displayNameSchema = z
  .string()
  .transform((name) => name.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ').trim())
  .pipe(z.string().min(1).max(40));
const createProfileSchema = z.object({
  username: usernameSchema,
  displayName: displayNameSchema,
  /** Older app versions don't send this. Only the time is stored, never a birth date. */
  adult: z.literal(true).optional(),
});

const sendRequestSchema = z.object({
  username: usernameSchema,
  text: z.string().trim().min(1).max(300),
});

const objectId = z
  .string()
  .regex(/^[0-9a-f]{24}$/)
  .transform((id) => new ObjectId(id));

const clientId = z.string().min(8).max(64);
const sendMessageSchema = z.object({
  clientId,
  text: z.string().trim().min(1).max(2000),
  /** Older app versions don't send this. */
  replyTo: clientId.nullish(),
});
// Only whole emoji from Unicode's own list, so a reaction can never carry text or half an emoji.
const oneEmoji = new RegExp('^\\p{RGI_Emoji}$', 'v');
const reactionSchema = z.object({ emoji: z.string().regex(oneEmoji) });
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

export interface AppLimits {
  usernameChecksPerMinute?: number;
  requestsPerHour?: number;
  messagesPerMinute?: number;
  messagesPerDay?: number;
  /** Reactions and unsent messages together. */
  messageChangesPerMinute?: number;
  perAccountPerMinute?: number;
}

/** Android version codes. 0 means "not set". */
export interface AppVersions {
  minVersionCode: number;
  latestVersionCode: number;
  /** Where to get the newest version. Without it, the app opens the support page. */
  updateUrl?: string | undefined;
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
  ipLimiter,
  isReady,
  versions = { minVersionCode: 0, latestVersionCode: 0 },
  usernameChecksPerMinute = 60,
  requestsPerHour = 30,
  messagesPerMinute = 120,
  messagesPerDay = 5000,
  messageChangesPerMinute = 60,
  perAccountPerMinute = 600,
}: Stores & {
  realtime: Realtime;
  verifyToken: VerifyToken;
  /** Deletes the Firebase account, which holds the phone number and email. */
  deleteSignIn?: ((uid: string) => Promise<void>) | undefined;
  ipLimiter: IpLimiter;
  /** Whether the database answers. */
  isReady: () => Promise<boolean>;
  versions?: AppVersions | undefined;
} & AppLimits) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'Strict-Transport-Security': 'max-age=31536000',
      'X-Content-Type-Options': 'nosniff',
    });
    next();
  });

  // For the host's "is it alive" check, so it must not depend on the database: a restart won't fix that.
  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use(ipLimiter);
  app.use(express.json({ limit: '16kb' }));

  app.get('/health/ready', async (_req, res) => {
    const ok = await isReady();
    res.status(ok ? 200 : 503).json({ ok });
  });

  app.get('/config', (_req, res) => {
    const { minVersionCode, latestVersionCode, updateUrl } = versions;
    res
      .set('Cache-Control', 'public, max-age=300')
      .json({ minVersionCode, latestVersionCode, ...(updateUrl ? { updateUrl } : {}) });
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
      .set('Cache-Control', 'private, max-age=86400')
      .send(photo);
  });

  app.use(publicPages());
  app.use(requireAuth(verifyToken));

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
  app.use(limitPerAccount(60_000, perAccountPerMinute));

  app.use(async (_req, res, next) => {
    res.locals.me = await users.findByUid(uidOf(res));
    next();
  });

  // Also for people without a profile, who still have a sign-in, and for suspended people. Reports stay.
  app.delete('/me', async (_req, res) => {
    const me = res.locals.me as WithId<UserDoc> | null;
    if (me) {
      const stores = { users, conversations, safety, photos, push };
      const others = await removeAccount(stores, me._id);
      realtime.disconnect(me._id);
      for (const other of others) realtime.emit(other, 'inbox');
    }

    let signInDeleted = false;
    if (deleteSignIn) {
      try {
        await deleteSignIn(uidOf(res));
        signInDeleted = true;
      } catch (error) {
        logError('Could not delete a sign-in account', error);
      }
    }
    res.json({ signInDeleted });
  });

  app.use((_req, res, next) => {
    if (res.locals.me?.suspendedAt) {
      res.status(403).json({ error: 'ACCOUNT_SUSPENDED' });
      return;
    }
    next();
  });

  app.get('/me', (_req, res) => {
    const user = res.locals.me as UserDoc | null;
    if (!user) {
      res.status(404).json({ error: 'PROFILE_NOT_FOUND' });
      return;
    }
    res.json(toProfile(user));
  });

  app.post('/me', usernameLimiter, async (req, res) => {
    const body = createProfileSchema.safeParse(req.body);
    if (!body.success) {
      const field = body.error.issues[0]?.path[0];
      const errors: Record<string, string> = { username: 'INVALID_USERNAME', adult: 'BAD_REQUEST' };
      res.status(400).json({ error: errors[String(field)] ?? 'INVALID_DISPLAY_NAME' });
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

  /** True if `other` blocked `me`, who must never find out: they are told there is no such person. */
  const hidesFrom = async (other: WithId<UserDoc>, me: WithId<UserDoc>) =>
    (await safety.hasBlocked(other._id, me._id)) && !(await safety.hasBlocked(me._id, other._id));

  app.get('/usernames/:username/availability', usernameLimiter, async (req, res) => {
    const username = usernameSchema.safeParse(req.params.username);
    if (!username.success) {
      res.status(400).json({ error: 'INVALID_USERNAME' });
      return;
    }
    const user = await users.findByUsername(username.data);
    const me = res.locals.me as WithId<UserDoc> | null;
    // Someone who was blocked is told that this person doesn't exist, so the name must look free too.
    const free = !user || (me !== null && (await hidesFrom(user, me)));
    res.json({ available: free && !isReserved(username.data) });
  });

  const requireProfile: RequestHandler = (_req, res, next) => {
    if (!res.locals.me) {
      res.status(403).json({ error: 'PROFILE_REQUIRED' });
      return;
    }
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
    await users.setDisplayName(me._id, displayName.data);
    res.json(toProfile({ ...me, displayName: displayName.data }));
  });

  const removePhotoAt = async (photoUrl: string | null | undefined) => {
    if (photoUrl) await photos.remove(photoUrl.slice('/photos/'.length));
  };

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
      const id = await photos.save(me._id, req.body);
      const photoUrl = `/photos/${id}`;
      const before = await users.setPhoto(me._id, photoUrl);
      if (!before) {
        // The account was deleted during the upload.
        await photos.remove(id);
        res.status(403).json({ error: 'PROFILE_REQUIRED' });
        return;
      }
      await removePhotoAt(before.photoUrl);
      res.json(toProfile({ ...me, photoUrl }));
    },
  );

  app.delete('/me/photo', async (_req, res) => {
    const me = meOf(res);
    const before = await users.setPhoto(me._id, null);
    await removePhotoAt(before?.photoUrl);
    res.json(toProfile({ ...me, photoUrl: null }));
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
    if (await safety.hasBlocked(me._id, user._id)) {
      res.json({ ...toProfile(user), relation: 'blocked' });
      return;
    }
    if (user.suspendedAt || (await hidesFrom(user, me))) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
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
    if (
      !to ||
      to.suspendedAt ||
      to._id.equals(me._id) ||
      (await safety.isBlocked(me._id, to._id))
    ) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    const result = await conversations.request(me._id, to._id, body.data.text);
    if (result !== 'SENT') {
      res.status(409).json({ error: result });
      return;
    }
    // Again, because a block or a deleted account may have come in between.
    if ((await safety.isBlocked(me._id, to._id)) || (await users.usable([to._id])).length === 0) {
      await conversations.remove(me._id, to._id);
      res.status(404).json({ error: 'USER_NOT_FOUND' });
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

  const requireChat: RequestHandler<{ id: string; messageId?: string }> = async (req, res, next) => {
    const chat = await conversations.chat(meOf(res)._id, req.params.id);
    if (!chat) {
      // Also for a request that is still waiting: its message can't be changed yet.
      const error = req.params.messageId ? 'MESSAGE_NOT_FOUND' : 'CHAT_NOT_FOUND';
      res.status(404).json({ error });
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
    limitPerAccount(24 * 60 * 60_000, messagesPerDay),
    requireChat,
    async (req, res) => {
      const body = sendMessageSchema.safeParse(req.body);
      if (!body.success) {
        res.status(400).json({ error: 'INVALID_TEXT' });
        return;
      }
      const me = meOf(res);
      const chat = chatOf(res);
      const sent = await conversations.send(chat, me._id, body.data);
      if (!sent) {
        res.status(404).json({ error: 'CHAT_NOT_FOUND' });
        return;
      }
      if (sent === 'UNSENT') {
        res.status(404).json({ error: 'MESSAGE_NOT_FOUND' });
        return;
      }
      const { message, created } = sent;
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

  const messageChangeLimiter = limitPerAccount(60_000, messageChangesPerMinute);

  const react = async (id: string | undefined, emoji: string | null, res: Response) => {
    const me = meOf(res);
    const chat = chatOf(res);
    const messageId = objectId.safeParse(id);
    const message = messageId.success
      ? await conversations.react(me._id, chat._id, messageId.data, emoji)
      : null;
    if (!message) {
      res.status(404).json({ error: 'MESSAGE_NOT_FOUND' });
      return;
    }
    realtime.updated(chat, [message]);
    res.json(toMessage(message, me._id));
  };

  const reactionPath = '/chats/:id/messages/:messageId/reaction';
  app.put(reactionPath, messageChangeLimiter, requireChat, async (req, res) => {
    const body = reactionSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'INVALID_EMOJI' });
      return;
    }
    await react(req.params.messageId, body.data.emoji, res);
  });

  app.delete(reactionPath, messageChangeLimiter, requireChat, async (req, res) => {
    await react(req.params.messageId, null, res);
  });

  app.delete('/chats/:id/messages/:messageId', messageChangeLimiter, requireChat, async (req, res) => {
    const chat = chatOf(res);
    const id = objectId.safeParse(req.params.messageId);
    const result = id.success
      ? await conversations.unsend(meOf(res)._id, chat._id, id.data)
      : 'NOT_YOURS';
    if (result === 'NOT_YOURS') {
      res.status(404).json({ error: 'MESSAGE_NOT_FOUND' });
      return;
    }
    if (result === 'UNSENT' && id.success) realtime.removed(chat, id.data);
    res.json({ ok: true });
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
    if (!other || other._id.equals(me._id) || (await hidesFrom(other, me))) {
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

  // All four parameters are needed: they are how Express recognises an error handler.
  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (res.headersSent) {
      // The reply is already on its way, so only the live update or notification after it failed.
      logError('Work after a reply failed', error);
      if (!res.writableEnded) res.destroy();
      return;
    }
    const status = typeof error?.status === 'number' ? error.status : 500;
    if (status >= 500) logError('A request failed', error);
    res.status(status).json({ error: status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST' });
  };
  app.use(onError);

  return app;
}
