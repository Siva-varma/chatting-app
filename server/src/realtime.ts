import type { Server as HttpServer } from 'node:http';
import type { ObjectId } from 'mongodb';
import { Server, type Socket } from 'socket.io';
import type { VerifyToken } from './auth.js';
import type { ConversationStore, MessageDoc } from './conversations.js';
import type { IpLimiter } from './limits.js';
import { logError } from './log.js';
import type { UserStore } from './users.js';

const MAX_CONNECTIONS = 5;
const TYPING_GAP_MS = 500;
const ACCOUNT_CHECK_MS = 30_000;

/** When an ID token that has already been verified runs out, in milliseconds. Null if it doesn't say. */
function tokenExpiry(token: string): number | null {
  try {
    const { exp } = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString());
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function toMessage(message: MessageDoc, me: ObjectId) {
  const { [me.toHexString()]: mine = null, ...others } = message.reactions ?? {};
  return {
    id: message._id.toHexString(),
    clientId: message.clientId,
    mine: message.senderId.equals(me),
    text: message.text,
    sentAt: message.sentAt,
    deliveredAt: message.deliveredAt,
    seenAt: message.seenAt,
    expiresAt: message.expiresAt,
    replyTo: message.replyTo ?? null,
    reactions: { mine, theirs: Object.values(others)[0] ?? null },
    rev: message.rev ?? 0,
  };
}

/**
 * Live updates. Everything here is also available over the normal API, so a phone that misses an
 * event only has to reload. Who is online is kept in memory, so run a single server process.
 */
export class Realtime {
  private readonly io: Server;
  private readonly conversations: ConversationStore;
  private readonly users: UserStore;
  private readonly accountCheck: NodeJS.Timeout;
  private closing = false;

  constructor(options: {
    server: HttpServer;
    users: UserStore;
    conversations: ConversationStore;
    verifyToken: VerifyToken;
    ipLimiter: IpLimiter;
  }) {
    this.users = options.users;
    this.conversations = options.conversations;
    this.io = new Server(options.server, {
      serveClient: false,
      maxHttpBufferSize: 10_000,
      transports: ['websocket'],
      connectTimeout: 20_000,
    });
    this.io.engine.use(options.ipLimiter);

    this.io.use(async (socket, next) => {
      try {
        const token = String(socket.handshake.auth.token ?? '');
        const user = await this.users.findByUid(await options.verifyToken(token));
        if (!user) throw new Error('No profile');
        if (user.suspendedAt) {
          next(new Error('ACCOUNT_SUSPENDED'));
          return;
        }
        socket.data.userId = user._id;
        socket.data.expiresAt = tokenExpiry(token);
        next();
      } catch {
        next(new Error('UNAUTHENTICATED'));
      }
    });
    this.io.on('connection', (socket) => this.onConnection(socket));
    this.accountCheck = setInterval(() => void this.dropUnusable(), ACCOUNT_CHECK_MS).unref();
  }

  private onConnection(socket: Socket) {
    const me = socket.data.userId as ObjectId;
    const first = !this.isOnline(me);
    void socket.join(me.toHexString());
    if (first) void this.announce(me);

    const open = [...(this.io.sockets.adapter.rooms.get(me.toHexString()) ?? [])];
    for (const id of open.slice(0, -MAX_CONNECTIONS)) this.io.sockets.sockets.get(id)?.disconnect(true);

    // Closing the transport, not the socket, makes the app reconnect at once with a new token.
    const expiresAt = socket.data.expiresAt as number | null;
    const expiry = expiresAt && setTimeout(() => socket.conn.close(), expiresAt - Date.now());

    let lastTyping = 0;
    socket.on('typing', async (chatId: unknown) => {
      if (typeof chatId !== 'string' || Date.now() - lastTyping < TYPING_GAP_MS) return;
      lastTyping = Date.now();
      try {
        const chat = await this.conversations.chat(me, chatId);
        const other = chat?.participantIds.find((id) => !id.equals(me));
        if (chat && other) this.emit(other, 'typing', { chatId: chat._id.toHexString() });
      } catch (error) {
        logError('Could not pass on typing', error);
      }
    });
    socket.on('disconnect', () => {
      if (expiry) clearTimeout(expiry);
      if (!this.isOnline(me) && !this.closing) void this.announce(me);
    });
  }

  private async announce(me: ObjectId) {
    try {
      const lastSeenAt = new Date();
      await this.users.touch(me, lastSeenAt);
      const contacts = await this.conversations.contacts(me);
      // Checked only now: a quick reconnect must not leave someone shown as offline.
      const online = this.isOnline(me);
      for (const { chatId, userId } of contacts) {
        this.emit(userId, 'presence', { chatId: chatId.toHexString(), online, lastSeenAt });
      }
    } catch (error) {
      logError('Could not announce presence', error);
    }
  }

  /** Accounts are suspended by a script outside this process, so look for them now and then. */
  async dropUnusable(): Promise<void> {
    const online = new Map<string, ObjectId>();
    for (const { data } of this.io.sockets.sockets.values()) {
      online.set((data.userId as ObjectId).toHexString(), data.userId);
    }
    if (online.size === 0) return;
    try {
      for (const id of await this.users.usable([...online.values()])) online.delete(id.toHexString());
      for (const id of online.values()) this.disconnect(id);
    } catch (error) {
      logError('Could not check the connected accounts', error);
    }
  }

  isOnline(userId: ObjectId): boolean {
    return (this.io.sockets.adapter.rooms.get(userId.toHexString())?.size ?? 0) > 0;
  }

  emit(userId: ObjectId, event: string, payload: object = {}): void {
    this.io.to(userId.toHexString()).emit(event, payload);
  }

  /** Sends a new message and reports whether a phone confirmed that it arrived. */
  async deliver(userId: ObjectId, message: MessageDoc): Promise<boolean> {
    if (!this.isOnline(userId)) return false;
    const payload = {
      chatId: message.conversationId.toHexString(),
      message: toMessage(message, userId),
    };
    const sockets = await this.io.in(userId.toHexString()).fetchSockets();
    const answers = await Promise.allSettled(
      sockets.map((socket) => socket.timeout(5000).emitWithAck('message', payload)),
    );
    return answers.some((answer) => answer.status === 'fulfilled');
  }

  /** Tells both people about new ticks, countdowns or reactions. */
  updated(chat: { participantIds: ObjectId[]; _id: ObjectId }, messages: MessageDoc[]): void {
    if (messages.length === 0) return;
    for (const userId of chat.participantIds) {
      this.emit(userId, 'updated', {
        chatId: chat._id.toHexString(),
        messages: messages.map((message) => toMessage(message, userId)),
      });
    }
  }

  /** Tells both people that a message was unsent. */
  removed(chat: { participantIds: ObjectId[]; _id: ObjectId }, id: ObjectId): void {
    for (const userId of chat.participantIds) {
      this.emit(userId, 'removed', { chatId: chat._id.toHexString(), ids: [id.toHexString()] });
      // Older apps don't know `removed`, but do reload their list of chats.
      this.emit(userId, 'inbox');
    }
  }

  disconnect(userId: ObjectId): void {
    this.io.in(userId.toHexString()).disconnectSockets(true);
  }

  async close(): Promise<void> {
    this.closing = true;
    clearInterval(this.accountCheck);
    await this.io.close();
  }
}
