import type { Collection, Db, ObjectId } from 'mongodb';
import { logError } from './log.js';

const MAX_PHONES = 10;
/** Firebase drops a token its phone has not used for 270 days. */
const TOKEN_LIFETIME_S = 270 * 24 * 60 * 60;

interface DeviceDoc {
  _id: string; // The push token.
  userId: ObjectId;
  updatedAt: Date;
}

/** Sends to the tokens and returns those that no longer exist. */
export type SendPush = (tokens: string[]) => Promise<string[]>;

export class PushService {
  private readonly devices: Collection<DeviceDoc>;

  constructor(
    db: Db,
    private readonly sendPush: SendPush | null,
  ) {
    this.devices = db.collection<DeviceDoc>('devices');
  }

  async createIndexes(): Promise<void> {
    await this.devices.createIndex({ userId: 1, updatedAt: -1 });
    await this.devices.createIndex({ updatedAt: 1 }, { expireAfterSeconds: TOKEN_LIFETIME_S });
  }

  /** A phone belongs to whoever signed in on it last. */
  async register(userId: ObjectId, token: string): Promise<void> {
    await this.devices.updateOne(
      { _id: token },
      { $set: { userId, updatedAt: new Date() } },
      { upsert: true },
    );
    const extra = await this.devices
      .find({ userId })
      .sort({ updatedAt: -1 })
      .skip(MAX_PHONES)
      .toArray();
    if (extra.length > 0) {
      await this.devices.deleteMany({ _id: { $in: extra.map((device) => device._id) } });
    }
  }

  async unregister(userId: ObjectId, token: string): Promise<void> {
    await this.devices.deleteOne({ _id: token, userId });
  }

  async removeAll(userId: ObjectId): Promise<void> {
    await this.devices.deleteMany({ userId });
  }

  /** Never throws: a failed notification must not make sending a message fail. */
  async notify(userId: ObjectId): Promise<void> {
    if (!this.sendPush) return;
    try {
      const devices = await this.devices
        .find({ userId })
        .sort({ updatedAt: -1 })
        .limit(MAX_PHONES)
        .toArray();
      if (devices.length === 0) return;
      const gone = await this.sendPush(devices.map((device) => device._id));
      if (gone.length > 0) await this.devices.deleteMany({ _id: { $in: gone } });
    } catch (error) {
      logError('Could not send a notification', error);
    }
  }
}
