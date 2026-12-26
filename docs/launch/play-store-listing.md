# Google Play listing

Draft text, ready to paste. Limits and rules checked on 26 December 2026 ([sources](#sources)).

Every claim matches the app from version code 7. If a feature changes, change this text too.

## App name (at most 30 characters)

    Ashlet: Disappearing Messages

## Short description (at most 80 characters)

    A private, playful chat for two. Messages delete 24 hours after they're seen.

## Full description (at most 4000 characters)

<!-- full:start -->
Say it. Then it's gone.

Ashlet is a small, private place for two. Send the silly joke, the sweet note or the late-night thought, and let it go. Every message is deleted for both of you 24 hours after it's seen, or after 7 days if it never is.

MESSAGES THAT DON'T PILE UP
• A countdown shows how long each seen message has left
• See when a message was sent, delivered and seen
• See when the other person is typing or online
• Reply to a message, or react with an emoji
• Changed your mind? Unsend a message for both of you
• When the time is up, the message is deleted from our server too

JUST THE TWO OF YOU
• One-to-one chats only: no groups and no public feed
• Someone new has to send a request, and you accept or decline
• If you decline, they aren't told
• People see your name, username and photo, never your email or phone number

MADE WITH CARE
• Screenshots and screen recordings of the app come out black
• Notifications never say who wrote, or what
• Lock the app with your fingerprint, face or PIN
• Block or report anyone. Blocking deletes the chat for both of you
• Delete your account whenever you like, in Settings
• No ads, and no analytics in the app

MAKE IT YOURS
• Dark and light themes
• Pick the colour you like

WHAT ASHLET CAN'T DO
We'd rather tell you now:
• Messages are encrypted on their way to and from our server, but they are not end-to-end encrypted. Whoever runs the server could read a message until it is deleted.
• Nothing can stop someone from taking a photo of the screen with another device.
• If someone reports a message, a copy is kept for 90 days so that we can review it, or longer if the law requires it.

Ashlet is for adults aged 18 and over. You need a Google account to sign in.
<!-- full:end -->

## Settings

| Field | Answer |
| --- | --- |
| App or game | App |
| Category | Communication. Do not pick Dating: Ashlet doesn't help anyone meet people. |
| Free or paid | **Owner decides.** A free app can never become paid later; a paid one can become free. |
| Contains ads | No |
| Email | The same address as `CONTACT_EMAIL` |
| Website | The server's address |
| Privacy policy | The server's address + `/privacy` |

## Search words

Use them in natural sentences, as above. Lists of keywords can get an app suspended.

disappearing messages, private chat, chat for couples, chat for two, messages that delete themselves,
one-to-one chat, app lock, screenshot blocking

## What not to say

- "End-to-end encrypted", "most private", "100% secure", "anonymous", "untraceable" or "no one can read it".
  These are untrue.
- "Hide your chats", "secret from your partner", or anything about cheating. Ashlet is a place *with* your partner.
- "Screenshot-proof". Say "screenshots come out black", and that a photo is still possible.
- "Best", "No. 1", "Free", other apps' names, reviews you wrote yourself, or emoji in the app name.
- Anything sexual, in words or pictures. It breaks Google Play's rules even in an 18+ app.

## Pictures

| Asset | Requirement |
| --- | --- |
| Icon | 512 × 512, 32-bit PNG, at most 1024 KB |
| Feature graphic | 1024 × 500, JPEG or 24-bit PNG without transparency |
| Phone screenshots | 2 to 8, JPEG or PNG. Make at least 4 at 1080 × 1920 or larger, upright (9:16) |

**The app blocks its own screenshots.** To make them, build a separate copy on your computer with the line
`"./plugins/with-screenshot-block",` removed from `mobile/app.json`. Never upload that copy, never use it for
real chats, and put the line back at once.

Use made-up names, such as Maya and Sam, and drawings instead of photos of real people.

| # | Screen | Caption |
| --- | --- | --- |
| 1 | Welcome animation | Say it. Then it's gone. |
| 2 | A playful chat with countdowns | Deleted 24 hours after it's seen |
| 3 | A request, with accept and decline | You decide who gets in |
| 4 | A lock screen with "You have something new" | Notifications that keep quiet |
| 5 | App lock | Locked with your fingerprint, face or PIN |
| 6 | Theme and colour choices | Make it yours |

Feature graphic: the logo on black, breaking into embers, with "Say it. Then it's gone."

## Sources

Read as search extracts, not full pages. See the note in [release-checklist.md](release-checklist.md#sources).

- Text limits: https://support.google.com/googleplay/android-developer/answer/9859152
- Metadata policy: https://support.google.com/googleplay/android-developer/answer/9898842
- Pictures: https://support.google.com/googleplay/android-developer/answer/9866151
