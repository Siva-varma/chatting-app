import type { ObjectId } from 'mongodb';
import type { ConversationStore } from './conversations.js';
import type { PhotoStore } from './photos.js';
import type { PushService } from './push.js';
import type { SafetyStore } from './safety.js';
import type { UserStore } from './users.js';

export interface Stores {
  users: UserStore;
  conversations: ConversationStore;
  safety: SafetyStore;
  photos: PhotoStore;
  push: PushService;
}

/** Deletes everything about a person except reports. Returns the people they had chats with. */
export async function removeAccount(stores: Stores, id: ObjectId): Promise<ObjectId[]> {
  // The profile goes last: if anything before it fails, the person can simply try again.
  const others = await stores.conversations.removeAll(id);
  await stores.safety.removeAll(id);
  await stores.push.removeAll(id);
  await stores.photos.removeAll(id);
  await stores.users.remove(id);
  // Once more, for a request that arrived while the rest was being deleted.
  return [...others, ...(await stores.conversations.removeAll(id))];
}
