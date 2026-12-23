import { z } from 'zod';

const RESERVED = new Set([
  'admin',
  'administrator',
  'help',
  'moderator',
  'official',
  'root',
  'security',
  'support',
  'system',
]);

/** Usernames are stored lowercase, so "Siva" and "siva" are the same name. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9_]{2,19}$/);

export function isReserved(username: string): boolean {
  return RESERVED.has(username);
}
