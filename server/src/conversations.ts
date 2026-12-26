import { randomUUID } from 'node:crypto';
import { type Collection, type Db, MongoServerError, ObjectId, type WithId } from 'mongodb';
import type { UserDoc } from './users.js';

/** Unseen messages, and requests nobody has accepted, are deleted after 7 days. */
export const UNSEEN_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
/** Everyone's copy of a message is deleted 24 hours after the recipient sees it. */
export const SEEN_LIFETIME_MS = 24 * 60 * 60 * 1000;
/** How long the ID of an unsent message is remembered, so a late retry can't bring it back. */
const UNSENT_MEMORY_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 50;
const DELIVERED_BATCH = 200;

interface Summary {
  messages: number;
  unread: number;
  unseen: number;
  /** When the chat will be empty. Null while a message is still waiting to be seen. */
  burnsAt: Date | null;
}
const NO_SUMMARY: Summary = { messages: 0, unread: 0, unseen: 0, burnsAt: null };

export interface ConversationDoc {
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

export interface MessageDoc {
  _id: ObjectId;
  /** Chosen by the sender's phone, so sending again after a lost reply can't post twice. */
  clientId: string;
  conversationId: ObjectId;
  senderId: ObjectId;
  text: string;
  sentAt: Date;
  deliveredAt: Date | null;
  seenAt: Date | null;
  expiresAt: Date;
  // Messages stored by an older server have none of these.
  /** The `clientId` of the message this answers. Never its text, which would outlive the original. */
  replyTo?: string | null;
  /** One emoji per person, by user ID. */
  reactions?: Record<string, string>;
  /** Goes up by one with every change, so phones can tell which of two copies is newer. */
  rev?: number;
}

/**
 * What unsending leaves in place of a message. It has no `conversationId`, so no chat ever finds it, but
 * its `clientId` still blocks a retry of the same message.
 */
interface UnsentDoc {
  _id: ObjectId;
  clientId: string;
  senderId: ObjectId;
  unsentFrom: ObjectId;
  expiresAt: Date;
}

type User = WithId<UserDoc>;
export type Relation = 'self' | 'none' | 'requested' | 'incoming' | 'chatting';
export type RequestResult = 'SENT' | 'ALREADY_CHATTING' | 'ALREADY_REQUESTED' | 'INCOMING_REQUEST';

const pairKey = (a: ObjectId, b: ObjectId) => [a.toHexString(), b.toHexString()].sort().join(':');

export class ConversationStore {
  private readonly conversations: Collection<ConversationDoc>;
  private readonly messages: Collection<MessageDoc>;
  /** The same collection as `messages`, because the two share the unique index on `clientId`. */
  private readonly unsent: Collection<UnsentDoc>;
  private readonly users: Collection<UserDoc>;

  constructor(db: Db) {
    this.conversations = db.collection<ConversationDoc>('conversations');
    this.messages = db.collection<MessageDoc>('messages');
    this.unsent = db.collection<UnsentDoc>('messages');
    this.users = db.collection<UserDoc>('users');
  }

  async createIndexes(): Promise<void> {
    await this.conversations.createIndex({ pairKey: 1 }, { unique: true });
    await this.conversations.createIndex({ participantIds: 1, lastMessageAt: -1 });
    await this.conversations.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await this.messages.createIndex({ conversationId: 1, _id: -1 });
    await this.messages.createIndex({ senderId: 1, clientId: 1 }, { unique: true });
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
        clientId: randomUUID(),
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

  /** Accepts or declines a request sent to `me`. Returns the sender, or null if there is no such request. */
  async answer(
    me: ObjectId,
    id: ObjectId,
    accept: boolean,
    now = new Date(),
  ): Promise<ObjectId | null> {
    const found = await this.conversations.findOneAndUpdate(
      {
        _id: id,
        participantIds: me,
        requestedBy: { $ne: me },
        status: 'pending',
        expiresAt: { $gt: now },
      },
      accept ? { $set: { status: 'accepted' }, $unset: { expiresAt: '' } } : { $set: { status: 'declined' } },
    );
    if (!found) return null;
    if (!accept) {
      await this.messages.deleteMany({ conversationId: id, senderId: found.requestedBy });
    }
    return found.requestedBy;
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
      const message = messages.find((m) => m.conversationId.equals(c._id));
      if (!from || from.suspendedAt || !message) return [];
      const { text, sentAt, _id } = message;
      return [{ id: c._id.toHexString(), from, messageId: _id.toHexString(), text, sentAt }];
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
    const accepted = found.filter((c) => c.status === 'accepted');
    const summaries = await this.summaries(me, accepted, now);
    return found.flatMap((c) => {
      const id = c._id.toHexString();
      const other = people.get(id);
      if (!other) return [];
      const connected = c.status === 'accepted';
      const status: 'chatting' | 'requested' = connected ? 'chatting' : 'requested';
      // A declined request has lost its message, so a count would give the decline away.
      const summary = (connected && summaries.get(id)) || NO_SUMMARY;
      return [{ id, with: other, status, lastMessageAt: c.lastMessageAt, ...summary }];
    });
  }

  private async summaries(
    me: ObjectId,
    conversations: ConversationDoc[],
    now: Date,
  ): Promise<Map<string, Summary>> {
    const rows = await this.messages
      .aggregate<{
        _id: ObjectId;
        messages: number;
        unread: number;
        unseen: number;
        burnsAt: Date;
      }>([
        {
          $match: {
            conversationId: { $in: conversations.map((c) => c._id) },
            expiresAt: { $gt: now },
          },
        },
        {
          $group: {
            _id: '$conversationId',
            messages: { $sum: 1 },
            unseen: { $sum: { $cond: [{ $eq: ['$seenAt', null] }, 1, 0] } },
            unread: {
              $sum: {
                $cond: [{ $and: [{ $eq: ['$seenAt', null] }, { $ne: ['$senderId', me] }] }, 1, 0],
              },
            },
            burnsAt: { $max: '$expiresAt' },
          },
        },
      ])
      .toArray();
    const byId = new Map(rows.map((row) => [row._id.toHexString(), row]));
    return new Map<string, Summary>(
      conversations.map((c) => {
        const id = c._id.toHexString();
        const row = byId.get(id);
        if (!row) return [id, NO_SUMMARY] as const;
        const { messages, unread, unseen } = row;
        return [id, { messages, unread, unseen, burnsAt: unseen === 0 ? row.burnsAt : null }] as const;
      }),
    );
  }

  /** The accepted chat with this ID, if `me` is in it. */
  async chat(me: ObjectId, id: string): Promise<ConversationDoc | null> {
    if (!ObjectId.isValid(id)) return null;
    return this.conversations.findOne({
      _id: new ObjectId(id),
      participantIds: me,
      status: 'accepted',
    });
  }

  /** Newest first. Pass the oldest message ID you hold as `before` to get the page above it. */
  async page(conversationId: ObjectId, before?: ObjectId, now = new Date()): Promise<MessageDoc[]> {
    return this.messages
      .find({
        conversationId,
        expiresAt: { $gt: now },
        ...(before ? { _id: { $lt: before } } : {}),
      })
      .sort({ _id: -1 })
      .limit(PAGE_SIZE)
      .toArray();
  }

  /**
   * `created` is false if this phone had already sent the same message. Returns null if the chat was
   * deleted in the meantime, and 'UNSENT' if this is a late retry of a message that was unsent.
   */
  async send(
    chat: ConversationDoc,
    from: ObjectId,
    input: { clientId: string; text: string; replyTo?: string | null | undefined },
    now = new Date(),
  ): Promise<{ message: MessageDoc; created: boolean } | 'UNSENT' | null> {
    const original = input.replyTo
      ? await this.messages.findOne({
          senderId: { $in: chat.participantIds },
          clientId: input.replyTo,
          conversationId: chat._id,
          expiresAt: { $gt: now },
        })
      : null;
    const message: MessageDoc = {
      _id: new ObjectId(),
      clientId: input.clientId,
      conversationId: chat._id,
      senderId: from,
      text: input.text,
      sentAt: now,
      deliveredAt: null,
      seenAt: null,
      expiresAt: new Date(now.getTime() + UNSEEN_LIFETIME_MS),
      replyTo: original?.clientId ?? null,
      rev: 0,
    };
    try {
      await this.messages.insertOne(message);
    } catch (error) {
      if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
      // Read once, because the message could be unsent between two reads.
      const existing = await this.messages.findOne({ senderId: from, clientId: input.clientId });
      if (existing && 'unsentFrom' in existing) return 'UNSENT';
      if (existing && !existing.conversationId.equals(chat._id)) {
        throw Object.assign(new Error('clientId belongs to another chat'), { status: 400 });
      }
      if (!existing) throw error;
      return { message: existing, created: false };
    }
    const { matchedCount } = await this.conversations.updateOne(
      { _id: chat._id },
      { $max: { lastMessageAt: now } },
    );
    if (matchedCount === 0) {
      // A block or a deleted account removed the chat, so nothing may stay behind in it.
      await this.messages.deleteOne({ _id: message._id });
      return null;
    }
    return { message, created: true };
  }

  /**
   * Marks messages sent to `me` as delivered, in one chat or in all of them. Returns the newest of those
   * changed: there can be far too many to hold in memory.
   */
  async markDelivered(me: ObjectId, conversationId?: ObjectId, now = new Date()) {
    const ids = conversationId
      ? [conversationId]
      : (
          await this.conversations
            .find({ participantIds: me, status: 'accepted' }, { projection: { _id: 1 } })
            .toArray()
        ).map((c) => c._id);
    const filter = {
      conversationId: { $in: ids },
      senderId: { $ne: me },
      deliveredAt: null,
      expiresAt: { $gt: now },
    };
    const found = await this.messages.find(filter).sort({ _id: -1 }).limit(DELIVERED_BATCH).toArray();
    if (!found[0]) return [];
    await this.messages.updateMany(
      { ...filter, _id: { $lte: found[0]._id } },
      { $set: { deliveredAt: now }, $inc: { rev: 1 } },
    );
    // Return what is stored, in case a message was also seen, unsent or reacted to just now.
    return this.messages
      .find({ ...filter, _id: { $in: found.map((m) => m._id) }, deliveredAt: { $ne: null } })
      .sort({ _id: -1 })
      .toArray();
  }

  /** Starts the 24-hour countdown on messages sent to `me`. Seeing one again doesn't restart it. */
  async markSeen(
    me: ObjectId,
    conversationId: ObjectId,
    ids: ObjectId[],
    now = new Date(),
  ): Promise<MessageDoc[]> {
    const mine = { _id: { $in: ids }, conversationId, senderId: { $ne: me } };
    await this.messages.updateMany({ ...mine, seenAt: null, expiresAt: { $gt: now } }, [
      {
        $set: {
          seenAt: now,
          deliveredAt: { $ifNull: ['$deliveredAt', now] },
          expiresAt: new Date(now.getTime() + SEEN_LIFETIME_MS),
          rev: { $add: [{ $ifNull: ['$rev', 0] }, 1] },
        },
      },
    ]);
    // Return what is stored rather than `now`, in case another phone saw a message first.
    return this.messages
      .find({ ...mine, seenAt: { $ne: null }, expiresAt: { $gt: now } })
      .toArray();
  }

  /** Sets or, with null, removes the reaction of `me`. Returns null if there is no such message. */
  async react(
    me: ObjectId,
    conversationId: ObjectId,
    id: ObjectId,
    emoji: string | null,
    now = new Date(),
  ): Promise<MessageDoc | null> {
    const message = { _id: id, conversationId, expiresAt: { $gt: now } };
    const mine = `reactions.${me.toHexString()}`;
    const changed = await this.messages.findOneAndUpdate(
      { ...message, [mine]: { $ne: emoji } },
      { ...(emoji ? { $set: { [mine]: emoji } } : { $unset: { [mine]: '' } }), $inc: { rev: 1 } },
      { returnDocument: 'after' },
    );
    // Nothing to change if the reaction was already like that.
    return changed ?? this.messages.findOne(message);
  }

  /**
   * Deletes a message `me` sent, for both people. ALREADY_GONE says nothing about whose it was, and
   * NOT_YOURS is only for messages that `me` can still see.
   */
  async unsend(
    me: ObjectId,
    conversationId: ObjectId,
    id: ObjectId,
    now = new Date(),
  ): Promise<'UNSENT' | 'ALREADY_GONE' | 'NOT_YOURS'> {
    const message = { _id: id, conversationId, expiresAt: { $gt: now } };
    // One step, so there is no moment at which a retry could store the message again.
    const removed = await this.messages.findOneAndUpdate({ ...message, senderId: me }, [
      {
        $replaceWith: {
          _id: '$_id',
          clientId: '$clientId',
          senderId: '$senderId',
          unsentFrom: '$conversationId',
          expiresAt: new Date(now.getTime() + UNSENT_MEMORY_MS),
        },
      },
    ]);
    if (!removed) return (await this.messages.findOne(message)) ? 'NOT_YOURS' : 'ALREADY_GONE';

    // The chat goes back to where it was in the list, unless a newer message has moved it since.
    const [newest] = await this.page(conversationId, undefined, now);
    await this.conversations.updateOne(
      { _id: conversationId, lastMessageAt: removed.sentAt },
      [{ $set: { lastMessageAt: newest?.sentAt ?? '$createdAt' } }],
    );
    return 'UNSENT';
  }

  /** Everyone `me` has an accepted chat with: the people who may see when `me` is online. */
  async contacts(me: ObjectId): Promise<{ chatId: ObjectId; userId: ObjectId }[]> {
    const found = await this.conversations
      .find({ participantIds: me, status: 'accepted' })
      .toArray();
    return found.flatMap((c) =>
      c.participantIds.filter((id) => !id.equals(me)).map((userId) => ({ chatId: c._id, userId })),
    );
  }

  /** Deletes the conversation between two people, with every message in it. */
  async remove(a: ObjectId, b: ObjectId): Promise<void> {
    const found = await this.conversations.findOneAndDelete({ pairKey: pairKey(a, b) });
    if (found) await this.removeMessages([found]);
  }

  /** Deletes everything `me` took part in. Returns the other people, so they can be told. */
  async removeAll(me: ObjectId): Promise<ObjectId[]> {
    const found = await this.conversations.find({ participantIds: me }).toArray();
    const ids = found.map((c) => c._id);
    await this.conversations.deleteMany({ _id: { $in: ids } });
    await this.removeMessages(found);
    return found.flatMap((c) => c.participantIds.filter((id) => !id.equals(me)));
  }

  private async removeMessages(from: ConversationDoc[]): Promise<void> {
    const ids = from.map((c) => c._id);
    const senders = from.flatMap((c) => c.participantIds);
    await this.messages.deleteMany({ conversationId: { $in: ids } });
    await this.unsent.deleteMany({ senderId: { $in: senders }, unsentFrom: { $in: ids } });
  }

  /** The chosen messages, limited to ones `from` really sent to `me`. */
  async messagesFrom(me: ObjectId, from: ObjectId, ids: ObjectId[]): Promise<MessageDoc[]> {
    const conversation = await this.conversations.findOne({ pairKey: pairKey(me, from) });
    if (!conversation) return [];
    return this.messages
      .find({ _id: { $in: ids }, conversationId: conversation._id, senderId: from })
      .toArray();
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
