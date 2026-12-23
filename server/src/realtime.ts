import type { Server as HttpServer } from 'node:http';
import type { ObjectId } from 'mongodb';
import { Server, type Socket } from 'socket.io';
import type { VerifyToken } from './auth.js';
import type { ConversationStore, MessageDoc } from './conversations.js';
import type { UserStore } from './users.js';

export function toMessage(message: MessageDoc, me: ObjectId) {
  return {
    id: message._id.toHexString(),
    clientId: message.clientId,
    mine: message.senderId.equals(me),
    text: message.text,
    sentAt: message.sentAt,
    deliveredAt: message.deliveredAt,
    seenAt: message.seenAt,
    expiresAt: message.expiresAt,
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

  constructor(options: {
    server: HttpServer;
    users: UserStore;
    conversations: ConversationStore;
    verifyToken: VerifyToken;
  }) {
    this.users = options.users;
    this.conversations = options.conversations;
    this.io = new Server(options.server, { serveClient: false, maxHttpBufferSize: 10_000 });

    this.io.use(async (socket, next) => {
      try {
        const uid = await options.verifyToken(String(socket.handshake.auth.token ?? ''));
        const user = await this.users.findByUid(uid);
        if (!user) throw new Error('No profile');
        socket.data.userId = user._id;
        next();
      } catch {
        next(new Error('UNAUTHENTICATED'));
      }
    });
    this.io.on('connection', (socket) => this.onConnection(socket));
  }

  private onConnection(socket: Socket) {
    const me = socket.data.userId as ObjectId;
    const first = !this.isOnline(me);
    void socket.join(me.toHexString());
    if (first) void this.announce(me, true);

    socket.on('typing', async (chatId: unknown) => {
      try {
        const chat = await this.conversations.chat(me, String(chatId));
        const other = chat?.participantIds.find((id) => !id.equals(me));
        if (chat && other) this.emit(other, 'typing', { chatId: chat._id.toHexString() });
      } catch (error) {
        console.error(error);
      }
    });
    socket.on('disconnect', () => {
      if (!this.isOnline(me)) void this.announce(me, false);
    });
  }

  private async announce(me: ObjectId, online: boolean) {
    try {
      const lastSeenAt = new Date();
      await this.users.touch(me, lastSeenAt);
      for (const { chatId, userId } of await this.conversations.contacts(me)) {
        this.emit(userId, 'presence', { chatId: chatId.toHexString(), online, lastSeenAt });
      }
    } catch (error) {
      console.error(error);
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

  /** Tells both people about new ticks or countdowns. */
  updated(chat: { participantIds: ObjectId[]; _id: ObjectId }, messages: MessageDoc[]): void {
    if (messages.length === 0) return;
    for (const userId of chat.participantIds) {
      this.emit(userId, 'updated', {
        chatId: chat._id.toHexString(),
        messages: messages.map((message) => toMessage(message, userId)),
      });
    }
  }

  disconnect(userId: ObjectId): void {
    this.io.in(userId.toHexString()).disconnectSockets(true);
  }

  async close(): Promise<void> {
    await this.io.close();
  }
}
