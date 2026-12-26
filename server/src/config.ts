import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1),
  MONGODB_DB: z.string().min(1).default('ashlet'),
  /**
   * How many proxies are in front of the server, to find a caller's real address. Render has three.
   * Too low and everyone shares one limit. Too high and a caller can make up their address.
   */
  TRUST_PROXY_HOPS: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.coerce.number().int().min(0).max(10).optional(),
  ),
  /** Set by Render itself. */
  RENDER: z.string().optional(),
  /** App versions, as Android version codes. 0 means "not set". */
  MIN_VERSION_CODE: z.coerce.number().int().min(0).default(0),
  LATEST_VERSION_CODE: z.coerce.number().int().min(0).default(0),
  PLAY_STORE_URL: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().min(1),
  /** The service account key as JSON. Needed for notifications and for deleting accounts fully. */
  FIREBASE_SERVICE_ACCOUNT: z
    .string()
    .optional()
    .transform((json, ctx) => {
      if (!json) return undefined;
      try {
        return JSON.parse(json) as Record<string, string>;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Not valid JSON' });
        return z.NEVER;
      }
    }),
});

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const result = schema.safeParse(env);
  if (!result.success) {
    const names = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error(`Missing or invalid environment variables: ${names}. See .env.example.`);
  }
  const { RENDER, TRUST_PROXY_HOPS = RENDER ? 3 : 0, ...config } = result.data;
  return { ...config, TRUST_PROXY_HOPS };
}
