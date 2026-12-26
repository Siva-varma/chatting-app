import { createHash } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { SEEN_LIFETIME_MS, UNSEEN_LIFETIME_MS } from '../src/conversations.js';
import { limitPerIp } from '../src/limits.js';
import { escapeHtml, publicPages } from '../src/pages.js';

const PATHS = [
  '/',
  '/privacy',
  '/terms',
  '/support',
  '/delete-account',
  '/community',
  '/child-safety',
];
const site = (env: NodeJS.ProcessEnv = {}) => express().use(publicPages(env));
const owner = { CONTACT_EMAIL: 'help@example.com', LEGAL_NAME: 'Example & Co' };
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.example';

/** The API without its database: neither the pages nor the sign-in check may need it. */
function apiWithoutStores() {
  const none = {} as never;
  return createApp({
    users: none,
    conversations: none,
    safety: none,
    photos: none,
    push: none,
    realtime: none,
    verifyToken: async () => {
      throw new Error('bad token');
    },
    ipLimiter: limitPerIp(1000, 0),
    isReady: async () => true,
  });
}

describe('public pages', () => {
  it.each([...PATHS, '/i/sunny'])('serves %s with strict headers and nothing external', async (path) => {
    const { text, headers } = await request(site(owner)).get(path).expect(200);
    expect(headers['content-type']).toBe('text/html; charset=utf-8');
    expect(headers['cache-control']).toBe('public, max-age=3600');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBe('no-referrer');

    const css = /<style>([^]*)<\/style>/.exec(text)![1]!;
    const hash = createHash('sha256').update(css).digest('base64');
    const csp = headers['content-security-policy'];
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain(`style-src 'sha256-${hash}'`);
    expect(csp).not.toContain('unsafe');

    expect(text).not.toMatch(/<script|<img|<iframe|<form|\son\w+=|\sstyle=|@import|url\(/i);
    expect(text.match(/<h1>/g)).toHaveLength(1);
    expect(text).toContain('Example &#38; Co');
    expect(text).toContain('href="mailto:help@example.com"');
    expect(text).not.toMatch(/not set|Not final|undefined/);
  });

  it('only links to pages that exist', async () => {
    for (const path of PATHS) {
      const { text } = await request(site()).get(path);
      for (const [, href] of text.matchAll(/href="(\/[^"]*)"/g)) expect(PATHS).toContain(href);
    }
  });

  it('shows placeholders on every page while the owner is not set', async () => {
    for (const env of [{}, { CONTACT_EMAIL: ' ', LEGAL_NAME: '' }, { CONTACT_EMAIL: '"><b>' }]) {
      for (const path of PATHS) {
        const { text } = await request(site(env)).get(path).expect(200);
        expect(text).toContain('[contact email not set]');
        expect(text).toContain('[legal name not set]');
        expect(text).toContain('Not final.');
        expect(text).not.toContain('mailto:');
      }
    }
  });

  it('escapes the legal name', async () => {
    expect(escapeHtml(`<a "b" 'c'>&`)).toBe('&#60;a &#34;b&#34; &#39;c&#39;&#62;&#38;');
    const { text } = await request(site({ LEGAL_NAME: '<b>x</b>' })).get('/terms');
    expect(text).not.toContain('<b>');
  });

  it('states the same lifetimes as the code, and that there is no end-to-end encryption', async () => {
    expect(SEEN_LIFETIME_MS).toBe(24 * 60 * 60 * 1000);
    expect(UNSEEN_LIFETIME_MS).toBe(7 * 24 * 60 * 60 * 1000);
    for (const path of ['/', '/privacy', '/terms', '/support']) {
      const { text } = await request(site()).get(path);
      expect(text).toContain('24 hours');
      expect(text).toContain('7 days');
      expect(text).toMatch(/not end-to-end encrypted/);
    }
  });

  it('is open to everyone, while the API still asks for a sign-in', async () => {
    const app = apiWithoutStores();
    for (const path of PATHS) await request(app).get(path).expect(200);
    await request(app).get('/me').expect(401, { error: 'UNAUTHENTICATED' });
    await request(app).get('/chats').expect(401);
    await request(app).get('/unknown').expect(401);
    await request(app).post('/privacy').expect(401);
    await request(app).get('/health').expect(200, { ok: true });
  });
});

describe('invite links', () => {
  it('shows who invited you and opens the app, without looking the person up', async () => {
    // There is no database here, so the page cannot depend on whether the person exists.
    const { text, headers } = await request(apiWithoutStores()).get('/i/Sunny_1').expect(200);
    expect(text).toContain('@sunny_1</span> invited you to Ashlet</h1>');
    expect(text).toContain('href="ashlet://i/sunny_1"');
    expect(headers['x-robots-tag']).toBe('noindex, nofollow');
  });

  it('refuses names that nobody can have, and never repeats them', async () => {
    for (const name of ['ab', '1abc', 'a'.repeat(21), '%3Cb%3Ebad', 'a%22onclick', 'support']) {
      const { text, headers } = await request(site()).get(`/i/${name}`).expect(404);
      expect(text).toContain('This link doesn’t work');
      expect(text).not.toContain('ashlet://');
      expect(text).not.toMatch(/<b>|onclick/);
      expect(headers['x-robots-tag']).toBe('noindex, nofollow');
    }
  });

  it('offers to install the app only with a real Google Play address', async () => {
    for (const path of ['/', '/i/sunny']) {
      const { text } = await request(site({ PLAY_STORE_URL })).get(path);
      expect(text).toContain(`href="${PLAY_STORE_URL}"`);
      for (const bad of [undefined, '', 'javascript:alert(1)', 'https://example.com/']) {
        const page = await request(site({ PLAY_STORE_URL: bad })).get(path);
        expect(page.text).not.toContain('Get it on Google Play');
      }
    }
  });
});
