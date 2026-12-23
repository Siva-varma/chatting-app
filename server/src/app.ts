import express, { type ErrorRequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth, uidOf, type VerifyToken } from './auth.js';
import { isReserved, usernameSchema } from './username.js';
import type { UserDoc, UserStore } from './users.js';

const createProfileSchema = z.object({
  username: usernameSchema,
  displayName: z.string().trim().min(1).max(40),
});

function toProfile(user: UserDoc) {
  return { username: user.username, displayName: user.displayName, photoUrl: user.photoUrl };
}

export function createApp({
  users,
  verifyToken,
  usernameChecksPerMinute = 60,
}: {
  users: UserStore;
  verifyToken: VerifyToken;
  usernameChecksPerMinute?: number;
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

  // Limited per account so the endpoint can't be used to harvest the list of usernames.
  const usernameLimiter = rateLimit({
    windowMs: 60_000,
    limit: usernameChecksPerMinute,
    keyGenerator: (_req, res) => uidOf(res),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'TOO_MANY_REQUESTS' },
  });

  app.get('/usernames/:username/availability', usernameLimiter, async (req, res) => {
    const username = usernameSchema.safeParse(req.params.username);
    if (!username.success) {
      res.status(400).json({ error: 'INVALID_USERNAME' });
      return;
    }
    const taken = isReserved(username.data) || (await users.usernameExists(username.data));
    res.json({ available: !taken });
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
