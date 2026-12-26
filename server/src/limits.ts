import type { IncomingMessage, ServerResponse } from 'node:http';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

/**
 * The address `hops` proxies away from us. Each proxy adds the address it was called from to the end of
 * X-Forwarded-For, so anything further left than our own proxies could have been made up by the caller.
 */
export function clientIp(req: IncomingMessage, hops: number): string {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((ip) => ip.trim())
    .filter(Boolean);
  const chain = [req.socket.remoteAddress ?? 'unknown', ...forwarded.reverse()];
  return chain[Math.min(hops, chain.length - 1)]!;
}

/**
 * Runs before sign-in is checked. Generous, because mobile networks put many people behind one address.
 * Uses only plain Node.js calls, because Socket.IO connections go through it too.
 */
export function limitPerIp(limit: number, hops: number) {
  return rateLimit({
    windowMs: 60_000,
    limit,
    keyGenerator: (req) => ipKeyGenerator(clientIp(req, hops)),
    standardHeaders: false,
    legacyHeaders: false,
    handler: (_req, res: ServerResponse) => {
      res.statusCode = 429;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'TOO_MANY_REQUESTS' }));
    },
  });
}
export type IpLimiter = ReturnType<typeof limitPerIp>;
