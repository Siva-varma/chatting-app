// Keep in step with server/src/username.ts, which has the final say.
const USERNAME = /^[a-z][a-z0-9_]{2,19}$/;

export function isValidUsername(username: string): boolean {
  return USERNAME.test(username);
}

/** Accepts what people naturally type, such as "@Siva_V ". */
export function cleanUsername(text: string): string {
  return text.trim().replace(/^@/, '').toLowerCase();
}
