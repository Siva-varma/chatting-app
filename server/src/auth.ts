import type { RequestHandler, Response } from 'express';

/** Checks a Firebase ID token and returns the user's Firebase UID. Throws if it is not valid. */
export type VerifyToken = (idToken: string) => Promise<string>;

export function requireAuth(verifyToken: VerifyToken): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) {
      res.status(401).json({ error: 'UNAUTHENTICATED' });
      return;
    }
    try {
      res.locals.uid = await verifyToken(token);
    } catch {
      res.status(401).json({ error: 'UNAUTHENTICATED' });
      return;
    }
    next();
  };
}

export function uidOf(res: Response): string {
  return res.locals.uid as string;
}
