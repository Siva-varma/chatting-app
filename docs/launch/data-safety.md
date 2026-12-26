# Data safety answers

For Play Console > App content > Data safety. Checked against the code at commit `58b1cb3` and Google's
definitions on 26 December 2026. The form can change: if a question isn't here, answer it from the code.
You are responsible for the answers, and a wrong one can get the app removed.

Two features were still being built when this was written: the 18+ confirmation, and holding reports. Neither
adds a new data type below. Check them when they are merged.

## Overview questions

| Question | Answer | Why |
| --- | --- | --- |
| Does the app collect or share required user data types? | **Yes** | See the table below |
| Is all collected data encrypted in transit? | **Yes** | True only if `EXPO_PUBLIC_API_URL` starts with `https://` in the release build. Check it. Live updates use the same address (`mobile/src/lib/live.ts`). |
| Which ways can people create an account? | **OAuth** (Google) | `mobile/src/lib/sign-in.ts`. Add "phone number" only if phone sign-in returns. |
| Delete account URL | `https://<server>/delete-account` | `server/src/pages.ts` |
| Can people ask for some data to be deleted without deleting the account? | **Yes** | They can remove their photo and unsend their messages, and messages delete themselves. The same URL explains it. |
| Independent security review | **No** | There hasn't been one |

**End-to-end encryption:** Google lets you leave out data that nobody but the two people can read. That does
**not** apply here: the server stores readable text (`MessageDoc.text` in `server/src/conversations.ts`).

## Shared data: none

Google doesn't count passing data to a company that works only for you ("service provider"), or that a person
sends on purpose to someone else. Google Firebase, Render and MongoDB Atlas work for us in that way. There is
no ad, analytics or crash-reporting code in `mobile/package.json` or `server/package.json`.

## Collected data

"Ephemeral" means kept only in memory for one request. Nothing below is, so answer **No** every time.

| Data type | Required? | Purposes | Evidence |
| --- | --- | --- | --- |
| Personal info > **Name** | Required | App functionality, Account management | `displayName` in `server/src/users.ts`. Firebase also holds the Google name. |
| Personal info > **Email address** | Required | Account management, Fraud prevention and security | Held by Firebase after Google sign-in. Never in our database. |
| Personal info > **User IDs** | Required | App functionality, Account management | `username`, `firebaseUid` in `server/src/users.ts` |
| Photos and videos > **Photos** | Optional | App functionality | Profile photo only, `server/src/photos.ts` |
| Messages > **Other in-app messages** | Required | App functionality, Fraud prevention and security | `server/src/conversations.ts`, and copies in reports in `server/src/safety.ts` |
| App activity > **Other actions** | Required | App functionality, Fraud prevention and security | Last online, delivered and seen times, reactions, requests, blocks and reports |
| Device or other IDs | Required | App functionality | Firebase installation ID, and the notification token in `server/src/push.ts` |

Why "Device or other IDs" is required: people can refuse notifications, but Firebase still creates its own ID
for the installation.

## Not collected

| Data type | Note |
| --- | --- |
| Phone number | Sign-in by phone is commented out in `mobile/src/app/welcome.tsx`. **Change this to collected (Account management, Fraud prevention and security) before it returns.** |
| Location | Never asked for. Firebase and Render receive IP addresses, as every internet service does. We don't use them for location. |
| Contacts, calendar, audio, files, health, web history | No code for these |
| Payments | None in the app. For a paid app, Google handles the payment. |
| Crash logs, diagnostics | No crash or analytics code |
| Date of birth | The 18+ step stores only when it was confirmed. Google has no special type for this. |

## How long data is kept

The form has no field for this, but the answers must match the [privacy policy](../../server/src/pages.ts).

| Data | Deleted | Evidence |
| --- | --- | --- |
| Message | 24 hours after it's seen, or 7 days after sending | `SEEN_LIFETIME_MS`, `UNSEEN_LIFETIME_MS`, and the `expiresAt` index |
| Reply reference and reactions | With their message | Stored inside it |
| Unsent message | At once. Its random ID, sender, time and chat stay for 24 hours, without the text | `unsend`, `UNSENT_MEMORY_MS` in `server/src/conversations.ts` |
| Request nobody accepts | 7 days | `expiresAt` on the conversation |
| Accepted chat, without its messages | On block or account deletion | `remove`, `removeAll` |
| Report, with message copies | 90 days, unless on hold | `REPORT_LIFETIME_MS` in `server/src/safety.ts` |
| Profile, photo, blocks, notification token | On account deletion | `DELETE /me` in `server/src/app.ts` |
| Sign-in at Firebase | On account deletion | Needs `FIREBASE_SERVICE_ACCOUNT` on the server. Without it, the app tries itself, and that can fail. |

Known gap: someone who signs in but never picks a username has a Firebase sign-in and no way to delete it in
the app, because `DELETE /me` needs a profile. They have to write to you.

## Sources

Read as search extracts, not full pages. See the note in [release-checklist.md](release-checklist.md#sources).

- Data safety form: https://support.google.com/googleplay/android-developer/answer/10787469
- Account deletion: https://support.google.com/googleplay/android-developer/answer/13327111
- What Firebase collects: https://firebase.google.com/docs/android/play-data-disclosure
