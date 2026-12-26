# Release checklist

Work from top to bottom. 📱 can be done on a phone, 💻 needs a computer. Rules checked on 26 December 2026.
Anything marked **LAWYER** is not settled by these documents.

**Plan for at least 4 to 6 weeks.** A new personal Google Play account must run a 14-day test with 12 people
before it can publish.

## 1. Decide first 📱

- [ ] **Who runs Ashlet:** you as a person, or a company? Google shows the legal name, address, email and phone number
      of the account on Google Play. If you don't want your home address there, ask a lawyer about a company.
- [ ] **Contact email.** Make a new one for Ashlet and read it every day.
- [ ] **Where to launch.** We suggest one country, India, first. Each country adds laws.
- [ ] **Free or paid.** A free app can't become paid later.
- [ ] **Who reads reports every day,** also when you are ill or away. See [moderation.md](moderation.md).
- [ ] Book a lawyer and an accountant with the questions [below](#questions-for-a-lawyer).

## 2. The app must have these before you upload

Google Play rejects chat apps without them. They were not in the code when this was written (commit `58b1cb3`).

- [ ] People agree to the terms and community guidelines **before** they can create a profile, with links to both.
- [ ] A link to the privacy policy inside the app, also after signing in.
- [ ] The "I'm 18 or older" step.
- [ ] The `child_safety` report reason, and a way to hold reports past 90 days.
- [ ] `ashlet://i/<username>` opens that person in the app. Without it, invite links do nothing.
- [ ] A way to delete the sign-in of someone who never picked a username.

The web pages already describe the 18+ step, the report reason and the hold. **Don't put the pages online
before those are.**

## 3. Put the pages online 📱

- [ ] In Render, open your service > Environment and set `CONTACT_EMAIL` and `LEGAL_NAME`. The name must match your
      Google Play account.
- [ ] Open `/`, `/privacy`, `/terms`, `/support`, `/delete-account`, `/community` and `/child-safety` in a private
      browser window. None may say "Not final" or "not set".
- [ ] Send a test email to the address on the page.
- [ ] **LAWYER** reads `/privacy`, `/terms`, `/community` and `/child-safety`. They are drafts.
- [ ] Check that `FIREBASE_SERVICE_ACCOUNT` is set. Without it, deleting an account may leave the sign-in behind.
- [ ] Check in MongoDB Atlas whether backups are on, and for how long they are kept. A long time would weaken the
      promise that messages are deleted.
- [ ] Check that your Render plan keeps the server running all the time. A server that sleeps makes messages late.

## 4. Create the Google Play account 📱

- [ ] Go to https://play.google.com/console. It costs US$25 once. Prepaid cards are refused.
- [ ] Choose **Personal** or **Organization**. An organization needs a D-U-N-S number, which is free but can take
      30 days. The 12-person test is described for personal accounts only.
- [ ] Prove your identity with a government ID in your legal name.
- [ ] Personal accounts also confirm that they have a real Android phone, in the Play Console app.
- [ ] Turn on two-step sign-in for this Google account.

## 5. Make your upload key 💻

The key proves that an update comes from you. The key in the project now is a public test key: never publish
with it.

1. Open a terminal **outside** the project folder. `keytool` comes with Java and Android Studio.
2. Run this as one line:

       keytool -genkeypair -v -keystore ashlet-upload.jks -storetype PKCS12 -alias upload -keyalg RSA -keysize 4096 -validity 10000

3. Choose a long password from a password manager. When it asks for a name, `Ashlet` is enough. The other
   answers can stay empty.

Keep it safe:

- [ ] Store the file and the password in a password manager, and a second copy of the file on a USB stick at home.
- [ ] Never put either in the project, in chat, in an email or on GitHub.
- [ ] If you lose it, the account owner can ask for a new upload key in Play Console. That works because Google
      keeps the real signing key (step 6). It takes about two days.

## 6. Build and upload 💻

- [ ] In `mobile/.env.local`, `EXPO_PUBLIC_API_URL` is your server's `https://` address.
- [ ] In `mobile/app.json`, raise `versionCode` by 1. Every upload needs a new number.
- [ ] `"./plugins/with-screenshot-block",` is still in `mobile/app.json`.
- [ ] In `mobile/`, run `npm ci`, then `npx expo prebuild --platform android --clean`.
- [ ] Open `mobile/android` in Android Studio. Choose Build > **Generate Signed App Bundle or APK** > Android App
      Bundle, pick `ashlet-upload.jks`, alias `upload`, and `release`.
- [ ] In Play Console, create the app and upload the `.aab` file to **Internal testing** first.
- [ ] Leave **Play App Signing** on. Google then signs the app with its own key, which it keeps.

The app must target Android 16 (API 36). The project's versions of React Native and Expo do that by default. Play
Console shows the number after the upload.

Without a computer, Expo's build service can build in the cloud. It isn't set up here, and it would
hold your key and `google-services.json`.

## 7. Connect Google sign-in 📱

**Skip this and nobody who installs from Google Play can sign in.**

1. In Play Console, search the settings for **App signing** (it has been under App integrity).
2. Copy **four** values: SHA-1 and SHA-256 of the *app signing key*, and SHA-1 and SHA-256 of the *upload key*.
3. In the Firebase console, open Project settings > Your apps > Ashlet > **Add fingerprint**. Add all four.
4. Download `google-services.json` again, put it in `mobile/`, raise `versionCode`, and build and upload again.
5. Install from the internal test link on a real phone and sign in.
6. Before you launch, remove the public test key's SHA-1 (`5E:8F:16:06…`) from this Firebase project. Anyone can
   use that key. For development, use a second Firebase project.

## 8. Fill in the forms 📱

- [ ] Store listing: [play-store-listing.md](play-store-listing.md)
- [ ] Data safety: [data-safety.md](data-safety.md)
- [ ] Content rating, 18+ audience and child safety: [content-rating.md](content-rating.md)
- [ ] Privacy policy: `https://<server>/privacy`
- [ ] Account deletion: `https://<server>/delete-account`
- [ ] Ads: No
- [ ] Any other declaration Play Console asks for, such as government, finance or health apps: No
- [ ] App access, below

### App access: how reviewers get in

Reviewers must be able to use every part, at any time, from any country. A normal Google login often asks
for a code on a new phone, and then the review fails.

- Make **two** new Google accounts only for reviews. Never give out your own.
- In Ashlet, make a profile on both, accept a chat between them and write some messages. Messages vanish within
  7 days, so **write new ones just before every review**, and don't delete these accounts.
- Try the first account on a phone it has never been used on. If Google asks for a code, reviewers will be stuck.
  The sturdier way is to bring back phone sign-in for a review with a Firebase **test phone number** and its fixed
  code. That needs a developer, and the lawyer's answer about SIM binding.

Text for Play Console, in English:

    All parts of the app need an account. Sign in is with Google.
    1. Tap "Continue with Google" and use: [test email 1], password: [password]
    2. Open the chat with @[test username 2] to send and read messages.
    3. To test requests, sign in on another device with: [test email 2], password: [password]
    Report: press and hold a message, or tap the person's name > Report.
    Block: tap the person's name > Block.
    Delete account: Settings > Delete account.
    Screenshots and recordings are black on purpose. This protects people's messages.
    Messages are deleted 24 hours after they are seen, so an empty chat is normal.

## 9. Closed test: 12 people, 14 days 📱

For personal accounts made after 13 November 2023.

- [ ] Invite 15 to 20 people you know, all 18 or older. At least 12 must stay in the test for 14 days **without a
      break**. Extra people protect you if some leave.
- [ ] Ask them to use the app really, in pairs, and to tell you what they think. Google can refuse if testers
      weren't active.
- [ ] Don't buy testers.
- [ ] Write down their feedback and what you changed. Google asks about it.
- [ ] After 14 days, choose **Apply for production**. The answer often takes about a week, sometimes longer.

Test this yourself: sign up, invite, accept, decline, notifications, report, block, app lock, delete an account
and sign up again.

## 10. Launch 📱

- [ ] All of section 2 is in the version you publish.
- [ ] The lawyer has answered, and the texts are changed.
- [ ] Choose only the countries you decided on. Play Console may start with more.
- [ ] Start with a small share of people if Play Console offers it.
- [ ] Set `PLAY_STORE_URL` in Render to the app's page. Install buttons then appear on the site and invites.
- [ ] Look at reports and email every day from now on.
- [ ] Read Google's policy emails. Rules change several times a year.

## Questions for a lawyer

Find someone who knows internet and privacy law in India. The notes are what we found, **not legal advice**. We
read only search extracts of the official pages, so the exact wording is not confirmed.

### India: IT Rules, 2021

- Is Ashlet an "intermediary", and which duties apply to a small one?
- **Grievance officer:** must we publish a name and contact details on the site? We believe so. The pages now show
  only one email address.
- **Response times:** since 20 February 2026, complaints must be acknowledged within 24 hours and resolved
  within 7 days. Government or court removal orders have 3 hours, and complaints about intimate images 2 hours.
  Can one person meet these?
- **Must we keep data we now delete?** We recall that the Rules ask for registration data to be kept 180 days after
  an account is closed, and removed content too, but **we could not confirm this**. Ashlet deletes an account at
  once and messages after 24 hours. If the duty applies, both the app and the privacy policy must change.
- What must the terms say, and how often must we remind people of them?

### India: child protection (POCSO Act)

- What must we report, to whom and how fast? The Supreme Court said in 2024 that platforms lose their legal
  protection if they don't follow the POCSO reporting rules (sections 19 and 20, and rule 11 of 2020).
- Must we also hand over the material, and how do we keep it without breaking the law ourselves?
- Must we report to NCMEC as well? Is a US law involved, because our providers are American?
- Are the steps in [moderation.md](moderation.md) right?

### India: Digital Personal Data Protection Act

- The Rules were notified in November 2025, and a government page says most duties start on **13 May 2027**. What do we
  need by then: a separate notice, consent, other languages, a grievance contact, breach reports?
- The Rules may also require some logs to be kept for a time. Does that apply to us? (Not confirmed.)
- Is asking "are you 18?" enough, when children's data needs a parent's proven consent?
- May data be stored outside India? Check the regions chosen in Render, Atlas and Firebase.

### India: SIM binding

- From **1 January 2027**, messaging apps that identify people by phone number must tie accounts to the SIM in the
  phone. The orders were sent to large apps. Would they reach Ashlet?
- Ashlet signs in with Google only, and phone sign-in is hidden. **Keep it off until this is answered.** Does staying
  without phone numbers keep us out of these orders?

### Before opening in the UK or EU

- **UK Online Safety Act:** we found no exception for small services. It asks for a written risk assessment of illegal
  content and an assessment of whether children can use the app. Ofcom accepts "children can't get in" only with
  strong age checks. **Our 18+ tick box is not enough.**
- **EU:** which parts of the Digital Services Act apply to a private chat app? Do we need a representative in the
  EU (or UK), legal reasons for each use of data, contracts with our providers, or a "trader" declaration?
- Until this is answered, leave the UK and EU out in Play Console.

### Everywhere

- Are the terms valid, and which country's law and courts should they name? We left this out on purpose.
- Is limiting our responsibility allowed, and in which words?
- Does "Ashlet" conflict with someone's trademark?

## Questions for an accountant

- If the app is paid, do we need to register for GST in India, and from which income? Google says a developer in
  India must work out their own GST, and pay GST on Google's fee ("reverse charge").
- Google keeps back some tax from Indian developers: 0.1% with a PAN, 5% without. How do we claim it?
- What tax applies to sales outside India?
- Person or company: which is better for tax and risk?

## Sources

All checked on 26 December 2026. **The official pages could not be opened from where this was written. The facts
come from a search engine's extracts of them.** Open each link before you rely on it.

| Topic | Page |
| --- | --- |
| 12 testers, 14 days | https://support.google.com/googleplay/android-developer/answer/14151465 |
| Account fee | https://support.google.com/googleplay/android-developer/answer/6112435 |
| Personal or organization, D-U-N-S | https://support.google.com/googleplay/android-developer/answer/13634885 |
| Free and paid | https://support.google.com/googleplay/android-developer/answer/6334373 |
| Upload key, Play App Signing | https://support.google.com/googleplay/android-developer/answer/9842756 |
| Android version (API 36) | https://support.google.com/googleplay/android-developer/answer/11926878 |
| Fingerprints in Firebase | https://support.google.com/firebase/answer/9137403 |
| Login details for reviewers | https://support.google.com/googleplay/android-developer/answer/15748846 |
| Privacy policy rules | https://support.google.com/googleplay/android-developer/answer/10144311 |
| Account deletion | https://support.google.com/googleplay/android-developer/answer/13327111 |
| Terms, reports and blocking | https://support.google.com/googleplay/android-developer/answer/9876937 |
| Child safety standards | https://support.google.com/googleplay/android-developer/answer/14747720 |
| Policy dates | https://support.google.com/googleplay/android-developer/table/12921780 |
| India: IT Rules, May 2026 text | https://www.mib.gov.in/sites/default/files/2026-05/it-rules-2021-2.pdf |
| India: questions on the 2026 changes | https://www.meity.gov.in/static/uploads/2025/10/065b6deb585441b5ccdf8be42502a49c.pdf |
| India: SIM binding | https://www.pib.gov.in/PressReleasePage.aspx?PRID=2348812 |
| India: Supreme Court on POCSO | https://api.sci.gov.in/supremecourt/2024/8562/8562_2024_1_1501_56073_Judgement_23-Sep-2024.pdf |
| India: data protection rules | https://www.pib.gov.in/PressReleasePage.aspx?PRID=2190655 |
| India: start date in May 2027 | https://www.pib.gov.in/PressReleasePage.aspx?PRID=2353332 |
| UK: illegal content | https://www.ofcom.org.uk/online-safety/illegal-and-harmful-content/illegal-content-duties-under-the-online-safety-act |
| UK: children's access | https://www.ofcom.org.uk/online-safety/illegal-and-harmful-content/quick-guide-to-childrens-access-assessments |
| EU: Digital Services Act | https://eur-lex.europa.eu/eli/reg/2022/2065/oj/eng |
| India: tax on Play sales | https://support.google.com/product-documentation/answer/15152449 |
