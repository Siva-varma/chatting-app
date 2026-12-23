import type { Collection, Db, ObjectId } from 'mongodb';
import type { MessageDoc } from './conversations.js';

const REPORT_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

export const REPORT_REASONS = ['spam', 'harassment', 'illegal', 'other'] as const;

interface BlockDoc {
  blockerId: ObjectId;
  blockedId: ObjectId;
  createdAt: Date;
}

/** Keeps its own copy of the messages, because the originals will be gone before anyone looks. */
interface ReportDoc {
  reporterId: ObjectId;
  reportedUserId: ObjectId;
  reportedUsername: string;
  reason: (typeof REPORT_REASONS)[number];
  messageCopies: { text: string; sentAt: Date }[];
  status: 'open';
  createdAt: Date;
  expiresAt: Date;
}

export class SafetyStore {
  private readonly blocks: Collection<BlockDoc>;
  private readonly reports: Collection<ReportDoc>;

  constructor(db: Db) {
    this.blocks = db.collection<BlockDoc>('blocks');
    this.reports = db.collection<ReportDoc>('reports');
  }

  async createIndexes(): Promise<void> {
    await this.blocks.createIndex({ blockerId: 1, blockedId: 1 }, { unique: true });
    await this.blocks.createIndex({ blockedId: 1 });
    await this.reports.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  }

  async block(blockerId: ObjectId, blockedId: ObjectId): Promise<void> {
    await this.blocks.updateOne(
      { blockerId, blockedId },
      { $setOnInsert: { createdAt: new Date() } },
      { upsert: true },
    );
  }

  async unblock(blockerId: ObjectId, blockedId: ObjectId): Promise<void> {
    await this.blocks.deleteOne({ blockerId, blockedId });
  }

  /** True if either person has blocked the other. */
  async isBlocked(a: ObjectId, b: ObjectId): Promise<boolean> {
    const found = await this.blocks.findOne({
      $or: [
        { blockerId: a, blockedId: b },
        { blockerId: b, blockedId: a },
      ],
    });
    return found !== null;
  }

  async blockedBy(blockerId: ObjectId): Promise<ObjectId[]> {
    const found = await this.blocks.find({ blockerId }).sort({ createdAt: -1 }).toArray();
    return found.map((block) => block.blockedId);
  }

  async report(input: {
    reporterId: ObjectId;
    reported: { _id: ObjectId; username: string };
    reason: ReportDoc['reason'];
    messages: MessageDoc[];
  }): Promise<void> {
    const now = new Date();
    await this.reports.insertOne({
      reporterId: input.reporterId,
      reportedUserId: input.reported._id,
      reportedUsername: input.reported.username,
      reason: input.reason,
      messageCopies: input.messages.map(({ text, sentAt }) => ({ text, sentAt })),
      status: 'open',
      createdAt: now,
      expiresAt: new Date(now.getTime() + REPORT_LIFETIME_MS),
    });
  }

  async removeAll(userId: ObjectId): Promise<void> {
    await this.blocks.deleteMany({ $or: [{ blockerId: userId }, { blockedId: userId }] });
  }
}
