import { ApiError } from './api';

const MESSAGES: Record<string, string> = {
  NETWORK: 'No connection. Check your internet and try again.',
  SERVER_ASLEEP: 'Ashlet is waking up, which can take a minute. Please try again soon.',
  TOO_MANY_REQUESTS: 'That’s a lot of tries. Please wait a while.',
};

/** What to tell the person. `otherwise` is for errors that have no message of their own here. */
export function errorMessage(
  error: unknown,
  otherwise = 'Something went wrong. Please try again.',
): string {
  return (error instanceof ApiError && MESSAGES[error.code]) || otherwise;
}

/** True if the same request may well work a little later. */
export function isTemporary(error: unknown): boolean {
  return error instanceof ApiError && ['NETWORK', 'SERVER_ASLEEP'].includes(error.code);
}
