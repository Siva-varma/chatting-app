# Handling reports

Google Play requires that you act on reports, and so do many laws. This is a daily job. If nobody can do it,
don't launch.

**A lawyer must check this page,** above all the parts on child safety and keeping evidence.

## Targets

These are our own goals. Where the law gives a shorter time, the law wins.

| Report | First look | Decision |
| --- | --- | --- |
| `child_safety` | The same day, first | At once |
| Someone in danger, or intimate images shared without consent | The same day | Within 2 hours of seeing it |
| `illegal`, `harassment` | 24 hours | 3 days |
| `spam`, `other` | 3 days | 7 days |
| Email complaint | Answer within 24 hours | 7 days |
| Order from a court or government | At once | **Call a lawyer.** In India the limit can be 3 hours. |

**The server doesn't alert you about new reports.** Look every day, at a fixed time. A message that was not
copied into a report is gone within 24 hours to 7 days, or at once if its sender unsends it.

## Look at reports

1. Sign in at https://cloud.mongodb.com, and open **Browse Collections** > your database > `reports`.
2. Filter `{ "status": "open" }`, and sort `{ "createdAt": 1 }` for the oldest first.
3. Look at `child_safety` first: `{ "status": "open", "reason": "child_safety" }`.
4. Read `reason` and `messageCopies`. For the profile, open `users` and filter
   `{ "_id": ObjectId("<reportedUserId>") }`. The photo is at your server's address + `photoUrl`.
5. Look for earlier reports about the same person: `{ "reportedUserId": ObjectId("...") }`.
6. When you're done, change `status` to `resolved`.

On a computer with the project and the server's settings in `server/.env`, the same is quicker: in `server`, run
`npm run moderate -- reports`, then `report <id>` and `resolve <id>`. The steps in MongoDB also work on a phone.

Reports contain other people's private messages. Look only at what you need, don't copy them elsewhere, and
don't browse chats that nobody reported. Turn on two-step sign-in for MongoDB, Firebase, Render, Google
and your email.

What a report can't tell you:

- It holds the reported person's messages only, not what the reporter wrote. Don't assume you know it all.
- It has no copy of the profile photo. Look before it changes.
- If the reported person has deleted their account, their Firebase ID is gone, and nothing stops them from
  signing up again.

## Decide

| What happened | Action |
| --- | --- |
| Nothing against the rules | Close the report. The reporter has already blocked them. |
| Rude, or a first minor case | Close, and watch for more reports |
| Bad profile photo | Remove the photo |
| Repeated spam or harassment, a scam, a threat, under 18 | Close the account |
| Child sexual abuse or exploitation | Follow the child safety steps below |

One report is a claim, not proof. People can also report to hurt someone.

### Remove a photo

In `photos`, delete the document with that `userId`. In `users`, set the person's `photoUrl` to `null`.
Phones may show their own copy for up to a day.

### Close an account

This is called suspending. Within 30 seconds the person can do nothing in Ashlet except delete their account.

- On a computer: `npm run moderate -- suspend <username>`. To undo it, use `unsuspend`.
- In MongoDB: in `users`, open the person's document, add a field `suspendedAt` with type **Date** and today's
  date. To undo it, delete the field again.

A suspended person can delete their account and sign up again. To stop that, also open
https://console.firebase.google.com > Authentication > Users, find their `firebaseUid` and choose **Disable
account**. They then can't delete their account in the app, so they have to ask by email.

If the case may go to the police, talk to a lawyer **before** you delete anything.

## Child safety: do this in order

1. **If a child is in danger now, call the police.** In India, 112.
2. **Never download, screenshot, forward or email the material.** Having it can be a crime, even if you mean well.
   Don't investigate or contact either person yourself.
3. **Put the report on hold** so that it isn't deleted after 90 days (next section).
4. **Suspend the account and disable it** in Firebase, as described above. Write down the user ID, the username, the time and what you
   did, but not the content.
5. **Report it to the authorities:**
   - India: https://cybercrime.gov.in, or the local police or Special Juvenile Police Unit
   - United States: NCMEC, https://report.cybertip.org
   - Elsewhere: the hotline at https://www.inhope.org, or the police
6. **Call your lawyer** the same day. Ask what else you must report, what to keep, and when you may remove it.
7. Then remove the content the way the authority or your lawyer tells you, and note the reference number.

Don't warn the person. Do this for text too: grooming, asking for material, and threats all count.

## Put a report on hold

Use this only when the law requires it, or for an investigation or legal case. The privacy policy promises
that.

- On a computer: `npm run moderate -- hold <id>`, and later `release <id>`, which deletes it 90 days after that.
- In MongoDB: in `reports`, open the document, delete the field `expiresAt`, and add `heldAt` with type **Date** and
  today's date. The report then stays until you put `expiresAt` back.

A hold keeps the report only. If the person deletes their account, their profile and photo are gone.

Keep a list of held reports with the reason and an end date, and check it every month. For reports to NCMEC, US
law asks providers to keep the contents for one year.

## Requests from police or other authorities

1. Never answer on the phone. Ask for it in writing and check that the sender is real, through a number you
   looked up yourself.
2. Send it to your lawyer before you answer, and note the deadline.
3. Give only what is asked for and what exists. Deleted messages can't be recovered.

## Requests to delete an account by email

1. The email should come from the Google address of the account. Compare it with Firebase > Authentication.
2. If it doesn't match, ask them to write from that address. Never ask for a password or a code.
3. On a computer, run `npm run moderate -- delete <username> yes`. It deletes everything except reports, and
   refuses while a report about them is on hold.
   If `FIREBASE_SERVICE_ACCOUNT` isn't set there, also delete the user in Firebase > Authentication.
4. Leave `reports` as they are.
5. Do it within 7 days, and answer when it's done.

If they can still use the app, deleting the account there is quicker and safer.

## If someone objects to a decision

Read it again with fresh eyes, or ask someone else to. Answer within 7 days. To reopen an account, choose
**Enable account** in Firebase. Their old chats don't come back.

## Sources

Checked 26 December 2026 as search extracts, not full pages.

- User content policy: https://support.google.com/googleplay/android-developer/answer/9876937
- Child safety standards: https://support.google.com/googleplay/android-developer/answer/14747720
- US reporting law: https://uscode.house.gov/us/usc/t18/s2258A/
- One year of keeping: https://www.congress.gov/118/plaws/publ59/PLAW-118publ59.htm
- India's IT Rules, with the 2026 changes: https://www.mib.gov.in/sites/default/files/2026-05/it-rules-2021-2.pdf
- India's Supreme Court on reporting duties: https://api.sci.gov.in/supremecourt/2024/8562/8562_2024_1_1501_56073_Judgement_23-Sep-2024.pdf
