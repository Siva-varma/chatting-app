import { randomBytes } from 'node:crypto';
import { Binary, type Collection, type Db, type ObjectId } from 'mongodb';

interface PhotoDoc {
  /** Random and unguessable: anyone holding the address can load the photo. */
  _id: string;
  userId: ObjectId;
  data: Binary;
}

export class PhotoStore {
  private readonly photos: Collection<PhotoDoc>;

  constructor(db: Db) {
    this.photos = db.collection<PhotoDoc>('photos');
  }

  async createIndexes(): Promise<void> {
    await this.photos.createIndex({ userId: 1 });
  }

  /** Does not delete the photo before it: that waits until the profile points to the new one. */
  async save(userId: ObjectId, data: Buffer): Promise<string> {
    const _id = randomBytes(24).toString('base64url');
    await this.photos.insertOne({ _id, userId, data: new Binary(data) });
    return _id;
  }

  async get(id: string): Promise<Buffer | null> {
    const photo = await this.photos.findOne({ _id: id }, { promoteBuffers: true });
    return photo ? (photo.data as unknown as Buffer) : null;
  }

  async remove(id: string): Promise<void> {
    await this.photos.deleteOne({ _id: id });
  }

  async removeAll(userId: ObjectId): Promise<void> {
    await this.photos.deleteMany({ userId });
  }
}

export function isJpeg(data: Buffer): boolean {
  return data.length > 4 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
}
