# Content rating and audience

Checked on 26 December 2026. The questionnaire changes, so read each question and answer what is true. A
wrong answer can get the app removed. Do it again whenever a feature changes an answer.

## Content rating questionnaire

Play Console > App content > Content ratings. Use the `CONTACT_EMAIL` address. For the category, choose the one
for social networking and communication.

| Question is about | Answer | Why |
| --- | --- | --- |
| Violence, sexual content, bad language, drugs or gambling **in the app itself** | No | The app comes with none |
| People can talk to each other or share content | **Yes** | Chats, names and profile photos |
| People can share pictures | **Yes** | Profile photos only. Chats are text. |
| People can block and report others | **Yes** | Both are in the app |
| Content is checked before others see it | No | Only after a report. Nothing is scanned. |
| Shares a person's exact location with others | No | |
| Digital purchases | No | Change this if you add in-app purchases |
| Sexual or adult app | No | It is for adults, but isn't sexual content |

The rating comes from these answers. It may be lower than 18, and that is fine: the rating describes the
content, while the next section says who the app is for. Never pick answers to get a certain rating.

## Target audience: 18 and over only

Play Console > App content > Target audience and content.

- Tick **18 and over** and nothing else.
- Appeals to children: **No**. Keep cartoon characters and toys out of the pictures.
- If Play Console offers to block people it knows are under 18, turn it on.

The app asks people to confirm that they are 18 or older. That is their word, not proof. Some countries want
more: see the UK question in [release-checklist.md](release-checklist.md#questions-for-a-lawyer).

## Is Ashlet an "anonymous chat" or "random chat" app?

Since 26 August 2026 Google has extra rules for these, including keeping out minors. Google means apps whose
**main purpose** is talking while someone's identity is deliberately hidden, or meeting random strangers.

Our reading is **no**: people exchange usernames with someone they know and accept each other first, and nothing
matches strangers. But people do choose their own name, so a reviewer could see it differently. That is one
more reason to stay 18+ and to complete the child safety declaration whatever the category.

## Child safety declaration

Play Console > App content > Child safety standards. Required for apps in the Social and Dating categories and
for anonymous or random chat. Fill it in if it is offered.

| Asked for | Answer |
| --- | --- |
| Address of your published standards | `https://<server>/child-safety` |
| A way to report inside the app | Yes: press and hold a message, or Report on a profile or request |
| You act when you learn of abuse material | Yes, **if you follow [moderation.md](moderation.md)** |
| You follow child safety laws, and report to NCMEC or your region's authority | Ask a lawyer first |
| Contact person | Someone who can really act, reads the inbox daily and knows moderation.md |

## Sources

Read as search extracts, not full pages. See the note in [release-checklist.md](release-checklist.md#sources).

- Content ratings: https://support.google.com/googleplay/android-developer/answer/9859655
- Target audience: https://support.google.com/googleplay/android-developer/answer/9867159
- Child safety standards: https://support.google.com/googleplay/android-developer/answer/14747720
- Age-restricted functionality: https://support.google.com/googleplay/android-developer/answer/16302250
- Dates: https://support.google.com/googleplay/android-developer/table/12921780
