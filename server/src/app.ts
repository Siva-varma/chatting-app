import express, { type ErrorRequestHandler, type RequestHandler, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { ObjectId, type WithId } from 'mongodb';
import { z } from 'zod';
import { requireAuth, uidOf, type VerifyToken } from './auth.js';
import type { ConversationStore } from './conversations.js';
import { isReserved, usernameSchema } from './username.js';
import type { UserDoc, UserStore } from './users.js';

const createProfileSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(1).max(40),
});

const sendRequestSchema = z.object({
  username: usernameSchema,
  text: z.string().trim().min(1).max(300),
});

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
  verifyToken,
  usernameChecksPerMinute = 60,
  requestsPerHour = 30,
}: {
  users: UserStore;
  conversations: ConversationStore;
  verifyToken: VerifyToken;
  usernameChecksPerMinute?: number;
  requestsPerHour?: number;
}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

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
  app.use(requireProfile);

  app.get('/users/:username', usernameLimiter, async (req, res) => {
    const username = usernameSchema.safeParse(req.params.username);
    const user = username.success ? await users.findByUsername(username.data) : null;
    if (!user) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    const relation = await conversations.relation(meOf(res)._id, user._id);
    res.json({ ...toProfile(user), relation });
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
    if (!to || to._id.equals(me._id)) {
      res.status(404).json({ error: 'USER_NOT_FOUND' });
      return;
    }
    const result = await conversations.request(me._id, to._id, body.data.text);
    if (result !== 'SENT') {
      res.status(409).json({ error: result });
      return;
    }
    res.status(201).json({ relation: 'requested' });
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
    const found =
      ObjectId.isValid(id) &&
      (await conversations.answer(meOf(res)._id, new ObjectId(id), answer === 'accept'));
    if (!found) {
      res.status(404).json({ error: 'REQUEST_NOT_FOUND' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/chats', async (_req, res) => {
    const chats = await conversations.chats(meOf(res)._id);
    res.json(chats.map((chat) => ({ ...chat, with: toProfile(chat.with) })));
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
