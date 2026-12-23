import { getAuth, getIdToken } from '@react-native-firebase/auth';

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';
const TIMEOUT_MS = 15_000;

export type Profile = { username: string; displayName: string; photoUrl: string | null };

export type Relation = 'self' | 'none' | 'requested' | 'incoming' | 'chatting' | 'blocked';
export type FoundUser = Profile & { relation: Relation };
export type ChatRequest = { id: string; from: Profile; messageId: string; text: string; sentAt: string };
export type Chat = {
  id: string;
  with: Profile;
  status: 'chatting' | 'requested';
  lastMessageAt: string;
  messages: number;
  unread: number;
  /** When the chat will be empty. Null while a message is still waiting to be seen. */
  burnsAt: string | null;
  online: boolean;
  lastSeenAt: string | null;
};
export type Message = {
  id: string;
  clientId: string;
  mine: boolean;
  text: string;
  sentAt: string;
  deliveredAt: string | null;
  seenAt: string | null;
  expiresAt: string;
};
export type ReportReason = 'spam' | 'harassment' | 'illegal' | 'other';
export const MESSAGES_PER_PAGE = 50;

/** `code` is the server's error code, or NETWORK if the server could not be reached. */
export class ApiError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'ApiError';
  }
}

let clockOffset = 0;

/** The server's time, so a phone with the wrong clock still shows the right countdown. */
export function serverNow(): number {
  return Date.now() + clockOffset;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

async function request<T>(
  path: string,
  body?: object | Uint8Array,
  method: Method = body ? 'POST' : 'GET',
): Promise<T> {
  const user = getAuth().currentUser;
  if (!user) throw new ApiError('UNAUTHENTICATED');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  let data: unknown;
  try {
    const token = await getIdToken(user);
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': body instanceof Uint8Array ? 'image/jpeg' : 'application/json',
      },
      body: body instanceof Uint8Array ? (body as BodyInit) : body && JSON.stringify(body),
      signal: controller.signal,
    });
    const date = Date.parse(response.headers.get('Date') ?? '');
    // The header only has whole seconds, so ignore differences too small to matter.
    if (date) clockOffset = Math.abs(date - Date.now()) > 5000 ? date - Date.now() : 0;
    data = await response.json();
  } catch {
    throw new ApiError('NETWORK');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw new ApiError((data as { error?: string }).error ?? 'UNKNOWN');
  return data as T;
}

/** Returns null when the signed-in account has not chosen a username yet. */
export async function getMyProfile(): Promise<Profile | null> {
  try {
    return await request<Profile>('/me');
  } catch (error) {
    if (error instanceof ApiError && error.code === 'PROFILE_NOT_FOUND') return null;
    throw error;
  }
}

export function createProfile(input: { username: string; displayName: string }): Promise<Profile> {
  return request<Profile>('/me', input);
}

export async function isUsernameAvailable(username: string): Promise<boolean> {
  const path = `/usernames/${encodeURIComponent(username)}/availability`;
  return (await request<{ available: boolean }>(path)).available;
}

/** Returns null when nobody has that exact username. */
export async function findUser(username: string): Promise<FoundUser | null> {
  try {
    return await request<FoundUser>(`/users/${encodeURIComponent(username)}`);
  } catch (error) {
    if (error instanceof ApiError && error.code === 'USER_NOT_FOUND') return null;
    throw error;
  }
}

export async function sendRequest(username: string, text: string): Promise<void> {
  await request('/requests', { username, text });
}

export function getRequests(): Promise<ChatRequest[]> {
  return request<ChatRequest[]>('/requests');
}

export async function answerRequest(id: string, answer: 'accept' | 'decline'): Promise<void> {
  await request(`/requests/${id}/${answer}`, {});
}

export function getChats(): Promise<Chat[]> {
  return request<Chat[]>('/chats');
}

/** Newest first. */
export function getMessages(chatId: string, before?: string): Promise<Message[]> {
  return request<Message[]>(`/chats/${chatId}/messages${before ? `?before=${before}` : ''}`);
}

export function sendMessage(chatId: string, clientId: string, text: string): Promise<Message> {
  return request<Message>(`/chats/${chatId}/messages`, { clientId, text });
}

export function markSeen(chatId: string, ids: string[]): Promise<Message[]> {
  return request<Message[]>(`/chats/${chatId}/seen`, { ids });
}

export function getBlocked(): Promise<Profile[]> {
  return request<Profile[]>('/blocks');
}

export async function setBlocked(username: string, blocked: boolean): Promise<void> {
  await request(`/users/${username}/${blocked ? 'block' : 'unblock'}`, {});
}

/** Also blocks the person. */
export async function report(
  username: string,
  reason: ReportReason,
  messageIds: string[],
): Promise<void> {
  await request('/reports', { username, reason, messageIds, block: true });
}

export function updateName(displayName: string): Promise<Profile> {
  return request<Profile>('/me', { displayName }, 'PATCH');
}

export function uploadPhoto(jpeg: Uint8Array): Promise<Profile> {
  return request<Profile>('/me/photo', jpeg, 'PUT');
}

export function removePhoto(): Promise<Profile> {
  return request<Profile>('/me/photo', undefined, 'DELETE');
}

/** `signInDeleted` is false if the server could not remove the Google or phone sign-in itself. */
export function deleteAccount(): Promise<{ signInDeleted: boolean }> {
  return request('/me', undefined, 'DELETE');
}

export async function addDevice(token: string): Promise<void> {
  await request('/devices', { token });
}

export async function removeDevice(token: string): Promise<void> {
  await request('/devices', { token }, 'DELETE');
}
