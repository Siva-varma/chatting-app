# Chatting app

A private Android chat app. Each message disappears 24 hours after it is seen.

- `mobile/`: the app (React Native, Expo)
- `server/`: the API (Node.js, Express, MongoDB)

Design: https://claude.ai/artifact/29PVsGGwpMg68WZeVzxZNa (private to its owner until shared)

Done so far: Google and phone sign-in, username and profile setup. The app does not use the new design yet.

## Set up Firebase

1. Create a project at https://console.firebase.google.com.
2. Add an Android app with the package name `com.chattingapp.mobile` and this debug SHA-1:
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

`npm test` needs MongoDB at `localhost:27017`, or set `TEST_MONGODB_URI`.

## Run the app

Needs Android Studio and a phone with USB debugging, or an emulator. Expo Go will not work, because the
app uses native Firebase code.

    cd mobile
    npm install
    cp .env.example .env.local    # then fill it in
    adb reverse tcp:4000 tcp:4000
    npm run android
