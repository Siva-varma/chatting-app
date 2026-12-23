import { type Collection, type Db, MongoServerError, ObjectId, type WithId } from 'mongodb';
import type { UserDoc } from './users.js';

/** Unseen messages, and requests nobody has accepted, are deleted after 7 days. */
export const UNSEEN_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

interface ConversationDoc {
  _id: ObjectId;
  /** Both user IDs in sorted order, so a pair can only ever have one conversation. */
  pairKey: string;
  participantIds: ObjectId[];
  requestedBy: ObjectId;
  status: 'pending' | 'accepted' | 'declined';
  lastMessageAt: Date;
  createdAt: Date;
  /** Set until the request is accepted. */
  expiresAt?: Date;
}

interface MessageDoc {
  _id: ObjectId;
  conversationId: ObjectId;
  senderId: ObjectId;
  text: string;
  sentAt: Date;
  deliveredAt: Date | null;
  seenAt: Date | null;
  expiresAt: Date;
}

type User = WithId<UserDoc>;
export type Relation = 'self' | 'none' | 'requested' | 'incoming' | 'chatting';
export type RequestResult = 'SENT' | 'ALREADY_CHATTING' | 'ALREADY_REQUESTED' | 'INCOMING_REQUEST';

const pairKey = (a: ObjectId, b: ObjectId) => [a.toHexString(), b.toHexString()].sort().join(':');

export class ConversationStore {
  private readonly conversations: Collection<ConversationDoc>;
  private readonly messages: Collection<MessageDoc>;
  private readonly users: Collection<UserDoc>;

  constructor(db: Db) {
    this.conversations = db.collection<ConversationDoc>('conversations');
    this.messages = db.collection<MessageDoc>('messages');
    this.users = db.collection<UserDoc>('users');
  }

  async createIndexes(): Promise<void> {
    await this.conversations.createIndex({ pairKey: 1 }, { unique: true });
    await this.conversations.createIndex({ participantIds: 1, lastMessageAt: -1 });
    await this.conversations.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.messages.createIndex({ conversationId: 1, sentAt: 1 });
    await this.messages.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  }

  /** MongoDB removes expired documents up to a minute or so late, so every read also checks the time. */
  private static live(now: Date) {
    return { $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] };
  }

  async relation(me: ObjectId, other: ObjectId, now = new Date()): Promise<Relation> {
    if (me.equals(other)) return 'self';
    const found = await this.conversations.findOne({
      pairKey: pairKey(me, other),
      ...ConversationStore.live(now),
    });
    if (!found) return 'none';
    if (found.status === 'accepted') return 'chatting';
    // The sender of a declined request still sees it as sent. We never tell them it was declined.
    if (found.requestedBy.equals(me)) return 'requested';
    return found.status === 'pending' ? 'incoming' : 'none';
  }

  async request(
    from: ObjectId,
    to: ObjectId,
    text: string,
    now = new Date(),
  ): Promise<RequestResult> {
    const key = pairKey(from, to);
    const expiresAt = new Date(now.getTime() + UNSEEN_LIFETIME_MS);

    // Two attempts: if someone changes the conversation in between, look again and answer from that.
    for (let attempt = 0; attempt < 2; attempt++) {
      await this.conversations.deleteOne({ pairKey: key, expiresAt: { $lte: now } });
      const existing = await this.conversations.findOne({ pairKey: key });
      if (existing?.status === 'accepted') return 'ALREADY_CHATTING';
      if (existing?.requestedBy.equals(from)) return 'ALREADY_REQUESTED';
      if (existing?.status === 'pending') return 'INCOMING_REQUEST';

      // The message goes in first, so nobody can ever see a request without its message.
      const conversationId = existing?._id ?? new ObjectId();
      const message: MessageDoc = {
        _id: new ObjectId(),
        conversationId,
        senderId: from,
        text,
        sentAt: now,
        deliveredAt: null,
        seenAt: null,
        expiresAt,
      };
      await this.messages.insertOne(message);
      const saved = existing
        ? await this.reopen(conversationId, from, now, expiresAt)
        : await this.insert({
            _id: conversationId,
            pairKey: key,
            participantIds: [from, to],
            requestedBy: from,
            status: 'pending',
            lastMessageAt: now,
            createdAt: now,
            expiresAt,
          });
      if (saved) return 'SENT';
      await this.messages.deleteOne({ _id: message._id });
    }
    throw new Error('The conversation kept changing while a request was being sent');
  }

  private async insert(conversation: ConversationDoc): Promise<boolean> {
    try {
      await this.conversations.insertOne(conversation);
      return true;
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) return false;
      throw error;
    }
  }

  /** Lets someone who declined a request change their mind and send one themselves. */
  private async reopen(id: ObjectId, from: ObjectId, now: Date, expiresAt: Date): Promise<boolean> {
    const result = await this.conversations.updateOne(
      { _id: id, status: 'declined', requestedBy: { $ne: from } },
      { $set: { status: 'pending', requestedBy: from, lastMessageAt: now, expiresAt } },
    );
    return result.modifiedCount === 1;
  }

  /** Accepts or declines a request sent to `me`. Returns false if there is no such request. */
  async answer(me: ObjectId, id: ObjectId, accept: boolean, now = new Date()): Promise<boolean> {
    const result = await this.conversations.updateOne(
      {
        _id: id,
        participantIds: me,
        requestedBy: { $ne: me },
        status: 'pending',
        expiresAt: { $gt: now },
      },
      accept ? { $set: { status: 'accepted' }, $unset: { expiresAt: '' } } : { $set: { status: 'declined' } },
    );
    if (result.modifiedCount === 0) return false;
    if (!accept) await this.messages.deleteMany({ conversationId: id });
    return true;
  }

  async incomingRequests(me: ObjectId, now = new Date()) {
    const found = await this.conversations
      .find({
        participantIds: me,
        requestedBy: { $ne: me },
        status: 'pending',
        expiresAt: { $gt: now },
      })
      .sort({ lastMessageAt: -1 })
      .limit(100)
      .toArray();
    const people = await this.people(me, found);
    const messages = await this.messages
      .find({ conversationId: { $in: found.map((c) => c._id) }, expiresAt: { $gt: now } })
      .toArray();
    return found.flatMap((c) => {
      const from = people.get(c._id.toHexString());
      const text = messages.find((m) => m.conversationId.equals(c._id))?.text ?? '';
      return from ? [{ id: c._id.toHexString(), from, text, sentAt: c.lastMessageAt }] : [];
    });
  }

  /** Accepted chats, plus requests `me` has sent that are still waiting. */
  async chats(me: ObjectId, now = new Date()) {
    const found = await this.conversations
      .find({
        participantIds: me,
        $and: [
          ConversationStore.live(now),
          { $or: [{ status: 'accepted' as const }, { requestedBy: me }] },
        ],
      })
      .sort({ lastMessageAt: -1 })
      .limit(200)
      .toArray();
    const people = await this.people(me, found);
    return found.flatMap((c) => {
      const other = people.get(c._id.toHexString());
      if (!other) return [];
      const status = c.status === 'accepted' ? ('chatting' as const) : ('requested' as const);
      return [{ id: c._id.toHexString(), with: other, status, lastMessageAt: c.lastMessageAt }];
    });
  }

  /** The other person in each conversation, by conversation ID. */
  private async people(me: ObjectId, conversations: ConversationDoc[]): Promise<Map<string, User>> {
    const otherId = (c: ConversationDoc) => c.participantIds.find((id) => !id.equals(me));
    const ids = conversations.flatMap((c) => otherId(c) ?? []);
    const users = await this.users.find({ _id: { $in: ids } }).toArray();
    const byId = new Map(users.map((user) => [user._id.toHexString(), user]));
    return new Map(
      conversations.flatMap((c) => {
        const user = byId.get(otherId(c)?.toHexString() ?? '');
        return user ? [[c._id.toHexString(), user] as const] : [];
      }),
    );
  }
}
