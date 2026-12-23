import { getAuth, getIdToken } from '@react-native-firebase/auth';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000';
const TIMEOUT_MS = 15_000;

export type Profile = { username: string; displayName: string; photoUrl: string | null };

export type Relation = 'self' | 'none' | 'requested' | 'incoming' | 'chatting';
export type FoundUser = Profile & { relation: Relation };
export type ChatRequest = { id: string; from: Profile; text: string; sentAt: string };
export type Chat = {
  id: string;
  with: Profile;
  status: 'chatting' | 'requested';
  lastMessageAt: string;
};

/** `code` is the server's error code, or NETWORK if the server could not be reached. */
export class ApiError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, body?: object): Promise<T> {
  const user = getAuth().currentUser;
  if (!user) throw new ApiError('UNAUTHENTICATED');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  let data: unknown;
  try {
    const token = await getIdToken(user);
    response = await fetch(`${API_URL}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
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
