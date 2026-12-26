import { type Collection, type Db, MongoServerError, type ObjectId, type WithId } from 'mongodb';

/** Phone number and email deliberately stay in Firebase and are never stored here. */
export interface UserDoc {
  firebaseUid: string;
  username: string;
  displayName: string;
  photoUrl: string | null;
  lastSeenAt: Date;
  createdAt: Date;
  /** When they said they are 18 or older. Missing for profiles made by older app versions. */
  adultConfirmedAt?: Date;
  /** Set by a moderator. While it is there, the account can't be used. */
  suspendedAt?: Date;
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

  async touch(id: ObjectId, now = new Date()): Promise<void> {
    await this.users.updateOne({ _id: id }, { $set: { lastSeenAt: now } });
  }

  async setDisplayName(id: ObjectId, displayName: string): Promise<void> {
    await this.users.updateOne({ _id: id }, { $set: { displayName } });
  }

  /** Returns the profile as it was before, so exactly one caller gets to delete each old photo. */
  setPhoto(id: ObjectId, photoUrl: string | null): Promise<WithId<UserDoc> | null> {
    return this.users.findOneAndUpdate(
      { _id: id },
      { $set: { photoUrl } },
      { returnDocument: 'before' },
    );
  }

  async setSuspended(id: ObjectId, suspended: boolean): Promise<void> {
    await this.users.updateOne(
      { _id: id },
      suspended ? { $set: { suspendedAt: new Date() } } : { $unset: { suspendedAt: '' } },
    );
  }

  /** Those of `ids` that still exist and are not suspended. */
  async usable(ids: ObjectId[]): Promise<ObjectId[]> {
    const found = await this.users
      .find({ _id: { $in: ids }, suspendedAt: { $exists: false } }, { projection: { _id: 1 } })
      .toArray();
    return found.map((user) => user._id);
  }

  async remove(id: ObjectId): Promise<void> {
    await this.users.deleteOne({ _id: id });
  }

  /** The unique indexes, not a prior lookup, decide who wins when two people pick the same name. */
  async create(input: {
    firebaseUid: string;
    username: string;
    displayName: string;
    adult?: true | undefined;
  }): Promise<CreateUserResult> {
    const now = new Date();
    const { adult, ...names } = input;
    const user: UserDoc = {
      ...names,
      photoUrl: null,
      lastSeenAt: now,
      createdAt: now,
      ...(adult ? { adultConfirmedAt: now } : {}),
    };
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
