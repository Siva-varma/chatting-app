import type { Collection, Db, ObjectId, WithId } from 'mongodb';
import type { MessageDoc } from './conversations.js';

const REPORT_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

export const REPORT_REASONS = ['spam', 'harassment', 'illegal', 'other', 'child_safety'] as const;

interface BlockDoc {
  blockerId: ObjectId;
  blockedId: ObjectId;
  createdAt: Date;
}

/** Keeps its own copy of the messages, because the originals will be gone before anyone looks. */
export interface ReportDoc {
  reporterId: ObjectId;
  reportedUserId: ObjectId;
  reportedUsername: string;
  reason: (typeof REPORT_REASONS)[number];
  messageCopies: { text: string; sentAt: Date }[];
  status: 'open' | 'resolved';
  createdAt: Date;
  resolvedAt?: Date;
  /** Set while the report must be kept, for example for the police. */
  heldAt?: Date;
  /** Missing while the report is on hold, so MongoDB never deletes it. */
  expiresAt?: Date;
}

export class SafetyStore {
  private readonly blocks: Collection<BlockDoc>;
  private readonly reportDocs: Collection<ReportDoc>;

  constructor(db: Db) {
    this.blocks = db.collection<BlockDoc>('blocks');
    this.reportDocs = db.collection<ReportDoc>('reports');
  }

  async createIndexes(): Promise<void> {
    await this.blocks.createIndex({ blockerId: 1, blockedId: 1 }, { unique: true });
    await this.blocks.createIndex({ blockedId: 1 });
    await this.reportDocs.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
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

  async hasBlocked(blockerId: ObjectId, blockedId: ObjectId): Promise<boolean> {
    return (await this.blocks.findOne({ blockerId, blockedId })) !== null;
  }

  async blockedBy(blockerId: ObjectId): Promise<ObjectId[]> {
    const found = await this.blocks.find({ blockerId }).sort({ createdAt: -1 }).limit(1000).toArray();
    return found.map((block) => block.blockedId);
  }

  async report(input: {
    reporterId: ObjectId;
    reported: { _id: ObjectId; username: string };
    reason: ReportDoc['reason'];
    messages: MessageDoc[];
  }): Promise<void> {
    const now = new Date();
    await this.reportDocs.insertOne({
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

  /** Child safety first, then oldest first. */
  reports(includeResolved: boolean): Promise<WithId<ReportDoc>[]> {
    return this.reportDocs
      .aggregate<WithId<ReportDoc>>([
        { $match: includeResolved ? {} : { status: 'open' } },
        { $set: { rank: { $cond: [{ $eq: ['$reason', 'child_safety'] }, 0, 1] } } },
        { $sort: { rank: 1, createdAt: 1 } },
        { $limit: 100 },
        { $unset: 'rank' },
      ])
      .toArray();
  }

  countUnresolved(): Promise<number> {
    return this.reportDocs.countDocuments({ status: 'open' });
  }

  findReport(id: ObjectId): Promise<WithId<ReportDoc> | null> {
    return this.reportDocs.findOne({ _id: id });
  }

  async resolveReport(id: ObjectId): Promise<void> {
    await this.reportDocs.updateOne(
      { _id: id },
      { $set: { status: 'resolved', resolvedAt: new Date() } },
    );
  }

  /** A held report stays until it is released, whatever its age. */
  async holdReport(id: ObjectId): Promise<void> {
    await this.reportDocs.updateOne(
      { _id: id },
      { $set: { heldAt: new Date() }, $unset: { expiresAt: '' } },
    );
  }

  /** Starts a fresh 90 days, so releasing an old report by mistake can still be undone. */
  async releaseReport(id: ObjectId): Promise<void> {
    await this.reportDocs.updateOne(
      { _id: id, heldAt: { $exists: true } },
      {
        $set: { expiresAt: new Date(Date.now() + REPORT_LIFETIME_MS) },
        $unset: { heldAt: '' },
      },
    );
  }

  async hasHeldReport(reportedUserId: ObjectId): Promise<boolean> {
    return (
      (await this.reportDocs.findOne({ reportedUserId, heldAt: { $exists: true } })) !== null
    );
  }

  async removeAll(userId: ObjectId): Promise<void> {
    await this.blocks.deleteMany({ $or: [{ blockerId: userId }, { blockedId: userId }] });
  }
}
