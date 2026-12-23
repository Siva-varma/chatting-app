import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1),
  MONGODB_DB: z.string().min(1).default('ashlet'),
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
  return result.data;
}
