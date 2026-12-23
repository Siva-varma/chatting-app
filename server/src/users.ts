import { type Collection, type Db, MongoServerError, type ObjectId, type WithId } from 'mongodb';

/** Phone number and email deliberately stay in Firebase and are never stored here. */
export interface UserDoc {
  firebaseUid: string;
  username: string;
  displayName: string;
  photoUrl: string | null;
  lastSeenAt: Date;
  createdAt: Date;
}

export type CreateUserResult =
  | { ok: true; user: UserDoc }
  | { ok: false; reason: 'USERNAME_TAKEN' | 'PROFILE_EXISTS' };

export class UserStore {
  private readonly users: Collection<UserDoc>;

  constructor(db: Db) {
    this.users = db.collection<UserDoc>('users');
  }

  async createIndexes(): Promise<void> {
    await this.users.createIndex({ firebaseUid: 1 }, { unique: true });
    await this.users.createIndex({ username: 1 }, { unique: true });
  }

  findByUid(firebaseUid: string): Promise<WithId<UserDoc> | null> {
    return this.users.findOne({ firebaseUid });
  }

  findByUsername(username: string): Promise<WithId<UserDoc> | null> {
    return this.users.findOne({ username });
  }

  findByIds(ids: ObjectId[]): Promise<WithId<UserDoc>[]> {
    return this.users.find({ _id: { $in: ids } }).toArray();
  }

  async usernameExists(username: string): Promise<boolean> {
    return (await this.users.findOne({ username }, { projection: { _id: 1 } })) !== null;
  }

  async touch(id: ObjectId, now = new Date()): Promise<void> {
    await this.users.updateOne({ _id: id }, { $set: { lastSeenAt: now } });
  }

  async update(id: ObjectId, change: Partial<Pick<UserDoc, 'displayName' | 'photoUrl'>>) {
    return this.users.findOneAndUpdate({ _id: id }, { $set: change }, { returnDocument: 'after' });
  }

  async remove(id: ObjectId): Promise<void> {
    await this.users.deleteOne({ _id: id });
  }

  /** The unique indexes, not a prior lookup, decide who wins when two people pick the same name. */
  async create(input: {
    firebaseUid: string;
    username: string;
    displayName: string;
  }): Promise<CreateUserResult> {
    const now = new Date();
    const user: UserDoc = { ...input, photoUrl: null, lastSeenAt: now, createdAt: now };
    try {
      await this.users.insertOne(user);
      return { ok: true, user };
    } catch (error) {
      if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
      const hasProfile = (await this.findByUid(input.firebaseUid)) !== null;
      return { ok: false, reason: hasProfile ? 'PROFILE_EXISTS' : 'USERNAME_TAKEN' };
    }
  }
}
