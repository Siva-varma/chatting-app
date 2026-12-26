/**
 * One line per error. The error's own message is left out on purpose: database and Firebase errors can
 * quote user IDs, usernames, push tokens or server addresses.
 */
export function logError(what: string, error?: unknown): void {
  const { name, code, codeName, stack } = (error ?? {}) as Record<string, unknown>;
  const frames = typeof stack === 'string' ? stack.split('\n').filter((l) => /^\s+at /.test(l)) : [];
  console.error(
    JSON.stringify({
      level: 'error',
      time: new Date().toISOString(),
      what,
      name,
      code,
      codeName,
      at: frames.slice(0, 4).map((line) => line.trim().slice(3)),
    }),
  );
}
