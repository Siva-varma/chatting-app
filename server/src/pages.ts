import { createHash } from 'node:crypto';
import { type Response, Router } from 'express';
import { isReserved, usernameSchema } from './username.js';

/**
 * The public web pages: a landing page, invite links, and the policies Google Play asks for. They
 * must describe what the code really does, so change them together with it, and update `UPDATED`.
 * The legal texts are drafts until a lawyer has read them. See docs/launch/.
 */
const UPDATED = '26 December 2026';
/** People confirm this when they sign up. If it changes, also change the app and Play Console. */
const MINIMUM_AGE = 18;

const CSS = `
:root{color-scheme:dark light;--bg:#000;--card:#131312;--line:#383634;--text:#f7f5f2;--muted:#a8a4a0;--accent:#e08a62;--on:#1c0d06;--link:#f0a582;--pale:#f0a582;--warn:#ff6b6b}
@media(prefers-color-scheme:light){:root{--bg:#fff;--card:#f7f3f0;--line:#d8cdc6;--text:#1d1410;--muted:#6a5f58;--accent:#b4532a;--on:#fff;--link:#a0461f;--pale:#d98a64;--warn:#c22f2f}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:1.0625rem/1.6 system-ui,-apple-system,Roboto,"Segoe UI",sans-serif;overflow-wrap:break-word}
header,main,footer{max-width:42rem;margin:0 auto;padding:0 1.25rem}
header{padding-top:1rem}
main{padding-bottom:2rem}
a{color:var(--link);text-underline-offset:.2em}
a:focus-visible{outline:3px solid var(--accent);outline-offset:3px;border-radius:4px}
.skip{position:absolute;left:-99rem}
.skip:focus{left:1rem;top:1rem;background:var(--bg);padding:.5rem}
.brand{display:inline-flex;align-items:center;gap:.6rem;min-height:3rem;color:var(--text);font-weight:700;font-size:1.2rem;text-decoration:none}
.brand svg{width:2rem;height:2rem}
.a{fill:var(--accent)}.p{fill:var(--pale)}
h1{font-size:clamp(2rem,8vw,2.75rem);line-height:1.12;letter-spacing:-.02em;margin:1.5rem 0 1rem;text-wrap:balance}
.who{display:block;font-size:min(1em,6.4vw);line-height:1.4}
h2{font-size:1.35rem;line-height:1.3;margin:2.25rem 0 .5rem}
p,ul,ol,dl{margin:.75rem 0}
ul,ol{padding-left:1.4rem}
li{margin:.4rem 0}
li::marker{color:var(--accent)}
dt{font-weight:700;margin-top:1.1rem}
dd{margin:.2rem 0 0;color:var(--muted)}
.lead{font-size:1.2rem;color:var(--muted)}
.muted{color:var(--muted);font-size:.95rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:1.25rem;padding:.35rem 1.15rem;margin:1.5rem 0}
.draft{border-color:var(--warn)}
.art{display:block;width:min(13rem,55vw);margin:1.5rem auto 0}
.button{display:block;max-width:24rem;margin:1rem 0;padding:.9rem 1.25rem;border:1px solid var(--accent);border-radius:999px;text-align:center;font-weight:700;text-decoration:none}
.main{background:var(--accent);color:var(--on)}
footer{border-top:1px solid var(--line);padding-top:.75rem;padding-bottom:2.5rem;color:var(--muted);font-size:.95rem}
footer ul{display:flex;flex-wrap:wrap;gap:0 1.25rem;list-style:none;padding:0}
footer li{margin:0}
footer a{display:inline-block;padding:.65rem 0}
`;

const HEADERS = {
  // Nothing may load, run, be sent or be framed. Only this exact style sheet is allowed.
  'Content-Security-Policy': [
    "default-src 'none'",
    `style-src 'sha256-${createHash('sha256').update(CSS).digest('base64')}'`,
    'img-src data:',
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'public, max-age=3600',
};

const LOGO = `<path class="a" d="M110 42H241L501 303V338a110 110 0 0 1-110 110H221L81 551V444A110 110 0 0 1 0 338V152A110 110 0 0 1 110 42Z"/>
<g class="a"><circle cx="273" cy="58" r="36"/><circle cx="326" cy="111" r="36"/><circle cx="379" cy="164" r="36"/><circle cx="432" cy="217" r="36"/><circle cx="485" cy="270" r="36"/><circle cx="344" cy="40" r="29"/><circle cx="397" cy="93" r="29"/><circle cx="450" cy="146" r="29"/><circle cx="503" cy="199" r="29"/></g>
<g class="p"><circle cx="412" cy="24" r="21"/><circle cx="466" cy="77" r="21"/><circle cx="519" cy="131" r="21"/><circle cx="476" cy="13" r="13"/><circle cx="530" cy="67" r="13"/></g>`;
const logo = (attributes: string) =>
  `<svg ${attributes} viewBox="0 0 543 551" aria-hidden="true" focusable="false">${LOGO}</svg>`;

const LINKS = [
  ['/privacy', 'Privacy'],
  ['/terms', 'Terms'],
  ['/community', 'Community guidelines'],
  ['/child-safety', 'Child safety'],
  ['/delete-account', 'Delete your account'],
  ['/support', 'Support'],
] as const;

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

type Owner = {
  /** HTML, safe to insert. A placeholder when unset, so that nobody launches without noticing. */
  name: string;
  contact: string;
  complete: boolean;
};

function ownerFrom(env: NodeJS.ProcessEnv): Owner {
  const name = env.LEGAL_NAME?.trim();
  const email = env.CONTACT_EMAIL?.trim();
  const valid = email && /^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(email) ? email : null;
  return {
    name: name ? escapeHtml(name) : '[legal name not set]',
    contact: valid ? `<a href="mailto:${valid}">${valid}</a>` : '[contact email not set]',
    complete: Boolean(name && valid),
  };
}

/** A button to the app's Google Play page, or nothing while there is no such page. */
function installButton(env: NodeJS.ProcessEnv): string {
  const url = env.PLAY_STORE_URL?.trim() ?? '';
  if (!url.startsWith('https://play.google.com/')) return '';
  return `<a class="button" href="${escapeHtml(url)}">Get it on Google Play</a>`;
}

type Page = { title: string; description: string; body: (owner: Owner, install: string) => string };

const updated = `<p class="muted">Last updated ${UPDATED}</p>`;

const PAGES: Record<string, Page> = {
  '/': {
    title: 'Ashlet: messages that burn away',
    description:
      'A private chat app for two adults at a time. Every message is deleted 24 hours after it is seen, or after 7 days if it never is.',
    body: (_owner, install) => `
${logo('class="art"')}
<h1>Say it. Then it’s gone.</h1>
<p class="lead">A private, playful place for the two of you. Every message is deleted for both people 24 hours after it’s seen, or after 7 days if it never is. For Android, and for adults only.</p>
${install}
<h2>What you get</h2>
<ul>
<li><strong>Chats for two.</strong> There are no groups and no public feed.</li>
<li><strong>Messages that don’t pile up.</strong> A countdown shows how long each seen message has left.</li>
<li><strong>You decide who gets in.</strong> Someone new sends one request. If you decline, they aren’t told.</li>
<li><strong>Only a username.</strong> People see your name, username and photo. Never your email or phone number.</li>
<li><strong>Screenshots come out black.</strong> So do screen recordings of the app.</li>
<li><strong>Quiet notifications.</strong> They never say who wrote, or what.</li>
<li><strong>App lock, block and report,</strong> and an account you can delete yourself, in Settings.</li>
</ul>
<h2>What it can’t do</h2>
<ul>
<li>Messages are encrypted on their way to and from our server, but they are <strong>not end-to-end encrypted</strong>. Whoever runs the server could read a message until it is deleted.</li>
<li>Nothing can stop someone from taking a photo of the screen with another device, or remembering what you wrote.</li>
</ul>
<p>There are no ads and no analytics in the app. <a href="/privacy">See exactly what we store, and for how long.</a></p>`,
  },

  '/privacy': {
    title: 'Privacy policy',
    description: 'What Ashlet stores, why, for how long, and who handles it for us.',
    body: ({ name, contact }) => `
<h1>Privacy policy</h1>
${updated}
<p>This policy covers the Ashlet app for Android, the server behind it and this website. Ashlet is run by ${name} (“we”). For anything about privacy, write to ${contact}.</p>
<div class="card"><p><strong>In short</strong></p>
<ul>
<li>Messages are deleted for both people 24 hours after they’re seen, or after 7 days if they never are. Unsending one deletes it sooner.</li>
<li>Messages are <strong>not end-to-end encrypted</strong>. We could technically read them until they are deleted.</li>
<li>We show no ads, use no analytics and don’t sell your data.</li>
<li>You can delete your account at any time. Only reports are kept after that.</li>
</ul></div>

<h2>What we store, and for how long</h2>
<dl>
<dt>Your sign-in</dt>
<dd>When you sign in with Google, Google Firebase holds your email address, the name and photo link of your Google account, and an account ID. If you signed in with a phone number, an option that is switched off at the moment, it holds that number instead. Our own database stores only the account ID. Kept until you delete your account.</dd>
<dt>Your profile</dt>
<dd>Your username, the name you chose, your photo if you add one, and when you joined. Kept until you change it or delete your account.</dd>
<dt>That you are an adult</dt>
<dd>Only the time at which you confirmed that you’re ${MINIMUM_AGE} or older. We don’t ask for your date of birth or an ID. Kept until you delete your account.</dd>
<dt>Messages</dt>
<dd>The text, who sent it in which chat, when it was sent, delivered and seen, which message it replies to, and the emoji each of you reacted with. All of it is deleted together, 24 hours after the other person sees the message, or 7 days after it was sent if they never do. At that moment our server stops showing it, and the database normally erases it within about a minute. Nobody can turn this off. If the sender unsends a message, it is deleted from our server for both people right away. For about 24 hours we then keep only its random ID, who sent it, when and in which chat, but not the text, so that a late retry from the phone can’t bring it back.</dd>
<dt>Requests and chats</dt>
<dd>Who sent a request to whom, who chats with whom, and the time of the last message. A request that isn’t accepted is deleted after 7 days, and if it’s declined its message is deleted at once. An accepted chat stays in your list, even when it’s empty, until one of you blocks the other or deletes their account.</dd>
<dt>When you were last online</dt>
<dd>One time, replaced whenever you open or leave the app. Kept until you delete your account. That you are typing is passed on but never stored.</dd>
<dt>A notification address for your phone</dt>
<dd>A code from Google Firebase that lets us send notifications to your phone, if you allow them. Kept until you log out, delete your account, or Google tells us it no longer works.</dd>
<dt>Who you have blocked</dt>
<dd>Kept until you unblock them or either of you deletes their account.</dd>
<dt>Reports</dt>
<dd>If you report someone, or someone reports you: who reported whom, the reason, the time, and copies of the messages the person reporting included. Deleted after 90 days, even if either account is deleted before that. We put a report on hold, and keep it longer, only when the law requires it or an investigation or legal case needs it.</dd>
<dt>Technical data</dt>
<dd>As with any internet service, the companies that run our systems receive your IP address when your phone connects. Google Firebase also uses it to prevent abuse of sign-in. Our own database doesn’t store it. Our server writes technical errors to a log kept by our hosting company for a limited time.</dd>
</dl>
<p>Ashlet doesn’t ask for your contacts, location, camera or microphone. If you choose a profile photo, only that photo is uploaded.</p>
<p>On your phone, the app keeps you signed in and remembers your app lock and colour settings. It doesn’t save messages to the phone’s storage. The phone may keep a temporary copy of profile photos.</p>

<h2>What we use it for</h2>
<ul>
<li>To run the app: signing you in, delivering messages, showing chats and sending notifications.</li>
<li>To keep people safe: handling blocks and reports, preventing abuse and spam, and meeting legal duties.</li>
</ul>
<p>We don’t use your data for advertising or profiling.</p>

<h2>Who can see it</h2>
<ul>
<li><strong>Other people on Ashlet.</strong> Anyone with an account who types your exact username can see your username, name and photo, unless one of you has blocked the other. People you have an accepted chat with can also see when you’re online or were last online, and when their messages were delivered and seen. No one sees your email or phone number.</li>
<li><strong>Your profile photo</strong> has a long, random web address. Anyone who has that address can open the photo without signing in.</li>
<li><strong>Us.</strong> Messages aren’t end-to-end encrypted, so whoever runs the server could read them until they are deleted. When someone sends a report, we can read the message copies in it.</li>
<li><strong>The companies that run our systems for us:</strong>
<ul>
<li>Google: Firebase Authentication for sign-in, and Firebase Cloud Messaging for notifications. Notifications only ever say “You have something new”.</li>
<li>Render: hosts our server.</li>
<li>MongoDB Atlas: hosts our database.</li>
</ul></li>
<li><strong>Authorities,</strong> if the law requires it, or to report child sexual abuse. We can only hand over what still exists.</li>
</ul>
<p>These companies may handle data in countries other than yours. We don’t sell your data or give it to advertisers.</p>

<h2>How it’s protected</h2>
<p>Data is encrypted while it travels between the app, our server and these companies. It is not end-to-end encrypted. On your phone, the app blocks screenshots and screen recordings and can ask for your fingerprint, face or PIN. No protection is perfect: someone can still photograph the screen with another device.</p>

<h2>Deleting your data</h2>
<p>In the app, go to Settings, then Delete account. Your profile, photo, chats, messages, blocks and notification address are deleted from our database right away, also for the people you chatted with, and we ask Firebase to delete your sign-in. Reports are the exception, as described above. If our providers keep backups, deleted data can remain in those for a limited time. <a href="/delete-account">More about deleting your account.</a></p>

<h2>Your rights</h2>
<p>Depending on where you live, you may have the right to see, correct, delete or receive a copy of your data, to object to how it’s used, or to complain to a data protection authority. You can change your name and photo, and delete your account, in the app. For anything else, including a complaint, write to ${contact}. We may need to check that the account is yours.</p>

<h2>Adults only</h2>
<p>Ashlet is for people aged ${MINIMUM_AGE} or older. The app asks you to confirm this, but doesn’t check it. If you believe someone younger is using Ashlet, write to ${contact} and we will look into it.</p>

<h2>This website</h2>
<p>These pages use no cookies, scripts or trackers. Invite links contain the username of the person who invited you. Our hosting company may log the address of a page you open.</p>

<h2>Changes</h2>
<p>If this policy changes, the new version appears here with a new date.</p>`,
  },

  '/terms': {
    title: 'Terms of use',
    description: 'The rules for using Ashlet.',
    body: ({ name, contact }) => `
<h1>Terms of use</h1>
${updated}
<p>These terms are an agreement between you and ${name} (“we”), who runs Ashlet. By creating an account you agree to them and to the <a href="/community">community guidelines</a>. If you don’t agree, please don’t use Ashlet.</p>

<h2>Who can use it</h2>
<p><strong>You must be ${MINIMUM_AGE} or older.</strong> The app asks you to confirm this, and we may close an account if we believe it isn’t true. You must also be allowed to use Ashlet under the laws that apply to you. Your account is for you alone. Keep your phone and your Google account secure, because whoever has them can use your account.</p>

<h2>What Ashlet does, and doesn’t</h2>
<ul>
<li>Messages are deleted for both people 24 hours after they’re seen, or after 7 days if they never are. We can’t bring them back, so don’t use Ashlet for anything you need to keep.</li>
<li>Messages are not end-to-end encrypted. The <a href="/privacy">privacy policy</a> says who could read them.</li>
<li>Android blocks screenshots of the app, but nothing stops a photo of the screen. We can’t promise that the other person has no copy.</li>
<li>Copies of reported messages are kept for 90 days, or longer when the law requires it or an investigation or legal case needs them.</li>
<li>Ashlet can’t make emergency calls.</li>
</ul>

<h2>What you may not do</h2>
<ul>
<li>Break the law, or the <a href="/community">community guidelines</a>. Sexual content involving children is never allowed, under any circumstances. See our <a href="/child-safety">child safety standards</a>.</li>
<li>Pretend to be someone else, or use Ashlet for spam or scams.</li>
<li>Attack, overload or get around the limits of the service, or collect other people’s data from it.</li>
</ul>

<h2>Your messages and photo</h2>
<p>What you write and upload stays yours. You allow us to store, copy and transmit it only as far as needed to run Ashlet, handle reports and meet legal duties. You are responsible for having the right to send it.</p>

<h2>Blocking, reports and closing accounts</h2>
<p>You can block or report anyone in the app. We may remove content, or suspend or close an account, if we reasonably believe these terms or the law were broken. If you think we got it wrong, write to ${contact}.</p>
<p>You can leave at any time by <a href="/delete-account">deleting your account</a>.</p>

<h2>Availability and responsibility</h2>
<p>We may change or stop Ashlet, or parts of it. It is provided as it is: we can’t promise that it will always work, or without mistakes. Nothing in these terms takes away rights that the law gives you, or limits responsibility that the law doesn’t allow us to limit.</p>

<h2>Changes and contact</h2>
<p>If these terms change, the new version appears here with a new date. Questions? Write to ${contact}.</p>`,
  },

  '/community': {
    title: 'Community guidelines',
    description: 'What is and isn’t allowed on Ashlet, and how to report it.',
    body: ({ contact }) => `
<h1>Community guidelines</h1>
${updated}
<p>Disappearing messages are for speaking freely, not for hurting people. Ashlet is for adults, and these rules apply to every message, request, username, name and photo.</p>
<h2>Never allowed</h2>
<ul>
<li><strong>Sexual abuse or exploitation of children,</strong> in any form. This includes images, text, jokes, grooming, and asking for or trading such material. Read our <a href="/child-safety">child safety standards</a>.</li>
<li><strong>Threats and violence.</strong> Threatening someone, encouraging violence or self-harm, or supporting terrorism.</li>
<li><strong>Harassment and hate.</strong> Bullying, stalking, controlling a partner, or attacking people for who they are.</li>
<li><strong>Anything sexual without consent.</strong> Unwanted sexual messages, sharing or threatening to share intimate content, or any demand for money or images.</li>
<li><strong>Illegal trade.</strong> Selling drugs, weapons, stolen goods or people.</li>
<li><strong>Scams and spam.</strong> Fraud, phishing, harmful links, or sending the same request to many people.</li>
<li><strong>Pretending to be someone else,</strong> or sharing another person’s private information.</li>
<li><strong>Nudity, violence or hate</strong> in a profile photo, name or username.</li>
<li><strong>Being under ${MINIMUM_AGE}.</strong></li>
</ul>
<h2>How to report</h2>
<ul>
<li><strong>A message:</strong> press and hold it in the chat.</li>
<li><strong>A person:</strong> open their profile from the chat, then choose Report. Their latest messages, up to five, go with it.</li>
<li><strong>A request:</strong> use the report button on the request.</li>
</ul>
<p>Pick the reason that fits best. If it’s about a child, always pick child safety, so that we see it first.</p>
<p>A copy of those messages is kept for 90 days so we can look at it, even after the originals are gone. We keep it longer only when the law requires it or an investigation or legal case needs it. The person isn’t told. Reporting also blocks them and deletes the chat for both of you.</p>
<p>Report soon: once a message has been deleted or unsent, we can’t see it any more. Copies already in a report stay, even if the message is unsent later.</p>
<p>If you can’t use the app, write to ${contact}. <strong>If someone is in danger now, call your local emergency number first.</strong></p>
<h2>What we do</h2>
<p>We review reports. Depending on how serious it is, we may take no action, remove a profile photo, or suspend or close an account. We report child sexual abuse material to the authorities. We don’t scan messages automatically, so your reports matter.</p>
<p>If we closed your account and you think that was a mistake, write to ${contact}.</p>`,
  },

  '/child-safety': {
    title: 'Child safety standards',
    description:
      'Ashlet’s standards against child sexual abuse and exploitation, and how to report it.',
    body: ({ name, contact }) => `
<h1>Child safety standards</h1>
${updated}
<p>These are the standards of the Ashlet app, run by ${name}, against child sexual abuse and exploitation (CSAE).</p>
<div class="card"><p><strong>We do not tolerate the sexual abuse or exploitation of children.</strong> If a child is in danger now, contact your local police or emergency number first.</p></div>
<h2>What is prohibited</h2>
<p>Any content or behaviour that sexually exploits, abuses or endangers a child is prohibited. This includes:</p>
<ul>
<li>child sexual abuse material (CSAM): any visual depiction of a child in sexually explicit conduct, including drawn, edited and computer-generated images</li>
<li>asking for, offering, sharing or linking to such material</li>
<li>grooming: building contact with a child for sexual purposes</li>
<li>sextortion: threatening a child to get sexual images, money or anything else</li>
<li>sexual comments about a child, or presenting a child in a sexual way</li>
<li>trafficking a child, or advertising a child for sex</li>
</ul>
<p>Ashlet is only for people aged ${MINIMUM_AGE} or older. The app asks everyone to confirm this but doesn’t check it, so please tell us if you think a child is using it.</p>
<h2>How to report it</h2>
<ol>
<li><strong>In the app:</strong> press and hold the message, or open the person’s profile and choose Report, or use the report button on a request. Then choose child safety as the reason. A copy of the messages you include is kept for us to review.</li>
<li><strong>By email:</strong> write to ${contact} with the username and what happened. <strong>Never send us the images themselves,</strong> and don’t save or forward them. That can be illegal, even to report them.</li>
<li><strong>To the authorities:</strong> to your local police, or online:
<ul>
<li>India: the <a href="https://cybercrime.gov.in/">National Cyber Crime Reporting Portal</a></li>
<li>United States: the <a href="https://report.cybertip.org/">NCMEC CyberTipline</a></li>
<li>Elsewhere: the hotline in your country, listed by <a href="https://www.inhope.org/">INHOPE</a></li>
</ul></li>
</ol>
<h2>What we do</h2>
<ul>
<li>We put reports about children’s safety ahead of all others.</li>
<li>When we learn of CSAM, we remove it and close the account behind it.</li>
<li>We report confirmed CSAM to the National Center for Missing &amp; Exploited Children (NCMEC) or the responsible authority in our region, as the law requires.</li>
<li>Reports are normally deleted after 90 days. We put these on hold and keep them longer when the law requires it or an investigation or legal case needs them.</li>
<li>We answer valid requests from the authorities. Messages that were already deleted can’t be recovered.</li>
</ul>
<h2>Contact for child safety</h2>
<p>Authorities, child safety organisations, Google Play and anyone else can reach the person responsible for child safety at ${contact}.</p>`,
  },

  '/delete-account': {
    title: 'Delete your account',
    description: 'How to delete your Ashlet account and data, in the app or without it.',
    body: ({ name, contact }) => `
<h1>Delete your Ashlet account</h1>
<p>You can delete your account and its data in the app, or by email if you no longer have the app. Ashlet is run by ${name}.</p>
<h2>In the app</h2>
<ol>
<li>Open Ashlet and go to <strong>Settings</strong>.</li>
<li>Tap <strong>Delete account</strong>.</li>
<li>Type your username to confirm.</li>
<li>Tap <strong>Delete my account</strong>.</li>
</ol>
<p>It happens right away and can’t be undone.</p>
<h2>Without the app</h2>
<p>Write to ${contact} with the subject “Delete my Ashlet account” and give:</p>
<ul>
<li>your username, or say that you never picked one</li>
<li>how you signed in: with Google or a phone number</li>
</ul>
<p>Write from the email address of the Google account you signed in with, so we can check that the account is yours. If you can’t, tell us and we’ll find another way to check. Never send us a password or a sign-in code.</p>
<h2>What is deleted</h2>
<ul>
<li>your profile: username, name, photo, and your confirmation that you’re an adult</li>
<li>all your requests, chats and messages, also for the people you chatted with</li>
<li>your last-online time, your blocks and your phone’s notification address</li>
<li>your sign-in at Google Firebase, with your email address or phone number. If that step fails, the app tells you. Write to us and we’ll finish it.</li>
</ul>
<p>Your Google account itself isn’t affected. Someone else can later take your username.</p>
<h2>What is kept, and for how long</h2>
<ul>
<li><strong>Reports,</strong> made by you or about you, with copies of the messages included in them: 90 days from the report, then deleted. This keeps people from escaping a report by deleting their account. We keep a report longer only when the law requires it or an investigation or legal case needs it.</li>
<li><strong>Technical records and backups</strong> held by the companies that run our systems may take longer to clear. The <a href="/privacy">privacy policy</a> lists those companies.</li>
</ul>
<h2>Delete only some data</h2>
<p>You don’t need to delete your account to remove your photo: go to Settings, then Edit profile. Messages delete themselves, and you can unsend your own sooner. Blocking someone deletes your chat with them for both of you.</p>`,
  },

  '/support': {
    title: 'Support',
    description: 'Help with Ashlet, and how to reach us.',
    body: ({ contact }) => `
<h1>Support</h1>
<p>Need help, found a problem or have a complaint? Write to ${contact}. Say which phone you have and what happened, but don’t include private messages, passwords or sign-in codes.</p>
<h2>Common questions</h2>
<dl>
<dt>When is a message deleted?</dt>
<dd>24 hours after the other person sees it, for both of you. If they never see it, 7 days after you sent it. If you unsend it, right away. “Seen” means it was on their screen, in an open and unlocked chat.</dd>
<dt>Can I get a deleted message back?</dt>
<dd>No. Neither can we.</dd>
<dt>Are messages end-to-end encrypted?</dt>
<dd>No, they are not end-to-end encrypted. They are encrypted on their way to and from our server, but whoever runs the server could read them until they are deleted.</dd>
<dt>Can someone still keep what I send?</dt>
<dd>Yes. Android makes screenshots and recordings of the app black, but someone can photograph the screen with another device.</dd>
<dt>Why hasn’t my request been answered?</dt>
<dd>We don’t tell you if a request was declined. It disappears after 7 days if it isn’t accepted.</dd>
<dt>Why don’t notifications say who wrote?</dt>
<dd>On purpose, so that nobody can read it on your lock screen.</dd>
<dt>I don’t get notifications.</dt>
<dd>Check that notifications are allowed for Ashlet in Android’s settings. The app needs Google Play services for them.</dd>
<dt>How do I block or report someone?</dt>
<dd>Open their profile from the chat. To report one message, press and hold it. See the <a href="/community">community guidelines</a>.</dd>
<dt>How do I delete my account?</dt>
<dd>In Settings, or by email. <a href="/delete-account">See how.</a></dd>
</dl>
<p><strong>If someone is in danger now, call your local emergency number.</strong> To report the abuse of a child, see <a href="/child-safety">child safety</a>.</p>`,
  },
};

/** Never says whether the person exists: that would let anyone test names without signing in. */
const invitePage = (username: string): Page => ({
  title: 'You’re invited',
  description: 'An invitation to chat on Ashlet.',
  body: (_owner, install) => `
<h1><span class="who">@${escapeHtml(username)}</span> invited you to Ashlet</h1>
<p class="lead">A private chat app for adults, where every message is deleted 24 hours after it’s seen.</p>
<a class="button main" href="ashlet://i/${encodeURIComponent(username)}">Open Ashlet</a>
${install}
<p>The button works once Ashlet is on your Android phone. You can also search for <strong>@${escapeHtml(username)}</strong> in the app.</p>
<p class="muted">Anyone can make a link like this. Only chat with people you know, and check the username with them.</p>`,
});

const NOT_FOUND: Page = {
  title: 'Link not found',
  description: 'This invite link doesn’t work.',
  body: () => `
<h1>This link doesn’t work</h1>
<p>Ask the person who sent it for a new one.</p>`,
};

function render(path: string, page: Page, owner: Owner, install: string): string {
  const title = path === '/' ? page.title : `${page.title} · Ashlet`;
  const links = LINKS.map(
    ([href, label]) =>
      `<li><a href="${href}"${href === path ? ' aria-current="page"' : ''}>${label}</a></li>`,
  ).join('\n');
  const draft = owner.complete
    ? ''
    : '<div class="card draft"><p><strong>Not final.</strong> This site still needs the name and contact address of whoever runs Ashlet.</p></div>';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${escapeHtml(page.description)}">
<link rel="icon" href="data:,">
<style>${CSS}</style>
</head>
<body>
<a class="skip" href="#main">Skip to the text</a>
<header><a class="brand" href="/">${logo('')}Ashlet</a></header>
<main id="main">
${draft}${page.body(owner, install)}
</main>
<footer><nav aria-label="Pages"><ul>
${links}
</ul></nav><p>Run by ${owner.name}. Contact: ${owner.contact}</p></footer>
</body>
</html>
`;
}

/** Everyone can read these, so mount them before the sign-in check. */
export function publicPages(env: NodeJS.ProcessEnv = process.env): Router {
  const router = Router();
  const owner = ownerFrom(env);
  const install = installButton(env);
  const send = (res: Response, html: string) => res.set(HEADERS).type('html').send(html);

  for (const [path, page] of Object.entries(PAGES)) {
    const html = render(path, page, owner, install);
    router.get(path, (_req, res) => void send(res, html));
  }

  router.get('/i/:username', (req, res) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    const username = usernameSchema.safeParse(req.params.username);
    // Reserved names could pass for the people who run the app.
    if (!username.success || isReserved(username.data)) {
      send(res.status(404), render('/i', NOT_FOUND, owner, install));
      return;
    }
    send(res, render('/i', invitePage(username.data), owner, install));
  });
  return router;
}
