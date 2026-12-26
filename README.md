# Ashlet

A private Android chat app. Each message disappears 24 hours after it is seen.

- `mobile/`: the app (React Native, Expo)
- `server/`: the API (Node.js, Express, MongoDB)

Design: https://claude.ai/artifact/29PVsGGwpMg68WZeVzxZNa (private to its owner until shared)

## What it does

- Sign in with Google or a phone number, then pick a unique username. People only ever see your name,
  username and photo.
- Someone new has to send a request, which you accept or decline. Declining is never revealed.
- Messages arrive live, with sent, delivered and seen ticks, typing, and online status.
- Reply to a message, react with an emoji, or unsend your own message for both people.
- Invite someone with a link that opens the app with your username filled in.
- A message is deleted for both people 24 hours after it is seen, or after 7 days if it never is. "Seen"
  means on the screen, in an open and unlocked chat. MongoDB removes it within about a minute, and the API
  stops returning it at once.
- Screenshots and recordings are black. Android enforces this; nothing can stop a photo of the screen.
- App lock, notifications that never say who wrote or what, block, report, and full account deletion.

Messages are encrypted on their way to and from the server, but not end to end: whoever runs the
server could read them until they are deleted. The plan to change that is in
[docs/encryption-plan.md](docs/encryption-plan.md).

## Set up Firebase

1. Create a project at https://console.firebase.google.com.
2. Add an Android app with the package name `com.ashlet.app` and this debug SHA-1:
   `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`.
   It is the key in Expo's project template, for development only. A store release needs its own key.
3. In Authentication > Sign-in method, turn on Google and Phone. Under Phone, add a test number and code,
   so that development sends no real SMS.
4. In Project settings, download `google-services.json` again (Google sign-in adds to it) and put it in `mobile/`.

## Run the server

Needs Node.js 22.24 or later and MongoDB, local or on Atlas.

    cd server
    npm install
    cp .env.example .env    # then fill it in
    npm run dev

`FIREBASE_SERVICE_ACCOUNT` can stay empty at first. It turns on notifications, and lets a deleted account
be removed from Firebase too.

`npm test` needs MongoDB at `localhost:27017`, or set `TEST_MONGODB_URI`.

## Run the app

Needs Android Studio and a phone with USB debugging, or an emulator. Expo Go will not work, because the
app uses native Firebase code.

    cd mobile
    npm install
    cp .env.example .env.local    # then fill it in
    adb reverse tcp:4000 tcp:4000
    npm run android

## Put the server online

Phones need to reach the server over HTTPS. Any host that runs Node.js and supports WebSockets works.

1. Create a MongoDB database, for example on Atlas, and allow your host to connect to it.
2. On the host, use the folder `server`, the build command `npm ci --include=dev && npm run build`, and the
   start command `npm start`. Set the variables from `server/.env.example` in the host's settings.
3. Run one server process only. Who is online is kept in its memory.
4. Set `EXPO_PUBLIC_API_URL` in `mobile/.env.local` to the server's `https://` address and build the app.

## Look at reports

In `server`, with the same `.env` as the server:

    npm run moderate -- reports

It lists open reports, child safety first. `npm run moderate` alone shows the other commands, such as
suspending an account or keeping a report as evidence. Reports are deleted after 90 days unless they are on
hold. See [docs/launch/moderation.md](docs/launch/moderation.md).

## Before publishing

- Create your own signing key, and add its SHA-1 to Firebase. Google Play adds a second one.
- The server shows the privacy policy, terms and other pages Google Play requires. Set `CONTACT_EMAIL` and
  `LEGAL_NAME` for them, and have a lawyer check the texts: they are drafts.
- Follow [docs/launch/release-checklist.md](docs/launch/release-checklist.md), step by step.
