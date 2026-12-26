import { type Db, ObjectId, type WithId } from 'mongodb';
import { removeAccount } from './accounts.js';
import { ConversationStore } from './conversations.js';
import { logError } from './log.js';
import { PhotoStore } from './photos.js';
import { PushService } from './push.js';
import { type ReportDoc, SafetyStore } from './safety.js';
import { UserStore } from './users.js';

export const USAGE = `Usage: npm run moderate -- <command>

  reports [all]          unresolved reports, or all; child safety first, then oldest first
  report <id>            one report with its messages
  resolve <id>           mark a report as dealt with
  hold <id>              keep a report past its 90 days, for example for the police
  release <id>           end the hold; the report is deleted 90 days from now
  suspend <username>     stop an account from being used, within 30 seconds
  unsuspend <username>   let it be used again
  delete <username> yes  delete an account and everything in it, for good

Reports outlive the account they are about: anyone can delete their own account, even when suspended.`;

/** Other people's text could otherwise contain codes that control the terminal. */
const plain = (text: string) => text.replace(/[\p{Cc}\p{Cf}]/gu, ' ');

function summary(report: WithId<ReportDoc>): string {
  const flags = [report.status, ...(report.heldAt ? ['ON HOLD'] : [])].join(', ');
  const { reason, reportedUsername, createdAt, messageCopies } = report;
  return `${report._id.toHexString()}  ${createdAt.toISOString()}  ${reason}  @${reportedUsername}  ${messageCopies.length} messages  (${flags})`;
}

/** Runs one command and returns what to show. Throws an error with a readable message if it can't. */
export async function moderate(
  db: Db,
  [command, target = '', extra]: string[],
  deleteSignIn?: (uid: string) => Promise<void>,
): Promise<string> {
  const users = new UserStore(db);
  const safety = new SafetyStore(db);
  const push = new PushService(db, null);

  const findReport = async () => {
    const report = /^[0-9a-f]{24}$/.test(target) && (await safety.findReport(new ObjectId(target)));
    if (!report) throw new Error('There is no report with that ID.');
    return report;
  };
  const findUser = async () => {
    const user = await users.findByUsername(target.replace(/^@/, '').toLowerCase());
    if (!user) throw new Error('There is no account with that username.');
    return user;
  };

  switch (command) {
    case 'reports': {
      const found = await safety.reports(target === 'all');
      const count = await safety.countUnresolved();
      return [`Unresolved reports: ${count}`, ...found.map(summary)].join('\n');
    }
    case 'report': {
      const report = await findReport();
      // Looked up by ID: the username may belong to someone else by now.
      const [account] = await users.findByIds([report.reportedUserId]);
      const state = !account ? 'deleted' : account.suspendedAt ? 'suspended' : 'active';
      return [
        summary(report),
        `Reported account: ${state}`,
        `Deleted: ${report.expiresAt?.toISOString() ?? 'never, it is on hold'}`,
        ...report.messageCopies.map((m) => `  ${m.sentAt.toISOString()}  ${plain(m.text)}`),
      ].join('\n');
    }
    case 'resolve':
      await safety.resolveReport((await findReport())._id);
      return 'Resolved.';
    case 'hold':
      await safety.holdReport((await findReport())._id);
      return 'On hold. It will not be deleted until you release it.';
    case 'release':
      await safety.releaseReport((await findReport())._id);
      return 'Released.';
    case 'suspend': {
      const user = await findUser();
      await users.setSuspended(user._id, true);
      await push.removeAll(user._id);
      return 'Suspended.';
    }
    case 'unsuspend':
      await users.setSuspended((await findUser())._id, false);
      return 'No longer suspended.';
    case 'delete': {
      const user = await findUser();
      if (extra !== 'yes') throw new Error('Add "yes" at the end to delete this account for good.');
      if (await safety.hasHeldReport(user._id)) {
        throw new Error('A report about this account is on hold. Release it first.');
      }
      const conversations = new ConversationStore(db);
      const photos = new PhotoStore(db);
      await removeAccount({ users, conversations, safety, photos, push }, user._id);
      try {
        if (!deleteSignIn) throw new Error('No service account');
        await deleteSignIn(user.firebaseUid);
        return 'Deleted.';
      } catch (error) {
        logError('Could not delete a sign-in account', error);
        return `Deleted, but not from Firebase. Delete this user ID there by hand: ${user.firebaseUid}`;
      }
    }
    default:
      throw new Error(USAGE);
  }
}
