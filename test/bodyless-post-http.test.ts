// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
// Staging bug (29 Nov 2026): the browser sends POST /auth/2fa/enroll with no body, which reaches the Worker as an
// empty stream; the router demanded application/json and the 2FA setup screen stayed on «جاري التجهيز».
// Fictional users only.
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { createApp } from '../src/worker/app';
import { resolvePrincipal } from '../src/modules/core/auth';
import { PW, rt, resetAuth, seedUser, send, loginFull } from './support/auth-harness';
import { REASON_TEXT } from '../src/shared/reason-text';
import { ORIGIN } from './support/harness';

beforeEach(resetAuth);
const app = createApp(rt, { resolvePrincipal });
/** A POST the way a browser sends fetch(url, {method:'POST'}): an empty stream, Content-Length 0, no Content-Type. */
async function browserPost(path: string, cookie: string | null, body: BodyInit = new Uint8Array(0), media: string | null = null) {
  const headers = new Headers({ origin: ORIGIN, 'content-length': '0' });
  if (cookie) headers.set('cookie', cookie);
  if (media) headers.set('content-type', media);
  const req = new Request(ORIGIN + '/api' + path, { method: 'POST', headers, body });
  if (media === null) req.headers.delete('content-type');
  const ctx = createExecutionContext(), res = await app.fetch(req, env, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, json: await res.json() as any };
}

it('first-login 2FA setup: an empty browser POST returns the secret', async () => {
  const u = await seedUser('admin');
  const login = await send('POST', '/auth/login', { body: { username: u.username, password: PW } });
  expect(login.json).toEqual({ next: 'enroll' });
  const r = await browserPost('/auth/2fa/enroll', login.cookie);
  expect(r.status).toBe(200);
  expect(r.json.secret).toEqual(expect.any(String));
});

it('owner can reset 2FA with an empty browser POST', async () => {
  const owner = await seedUser('owner', { totp: true }), target = await seedUser('admin', { totp: true });
  const cookie = await loginFull(owner);
  expect((await browserPost(`/users/${target.id}/2fa/reset`, cookie)).status).toBe(200);
});

it('a non-empty body still needs the declared media type, and an empty body to a route that needs one is still refused', async () => {
  const u = await seedUser('sales'), cookie = await loginFull(u);
  const headers = new Headers({ origin: ORIGIN, cookie, 'content-type': 'text/plain' });
  const ctx = createExecutionContext();
  const res = await app.fetch(new Request(ORIGIN + '/api/auth/password', { method: 'POST', headers, body: '{}' }), env, ctx);
  await waitOnExecutionContext(ctx);
  // ٨ ديسمبر ٢٠٢٦: حارس الجسم بقى يسمّي السبب (media_type_unsupported) بدل النص الإنجليزي.
  expect(await res.json()).toMatchObject({ error: { code: 'validation', reason: 'media_type_unsupported', message: REASON_TEXT.media_type_unsupported } });
  expect((await browserPost('/auth/password', cookie)).status).toBe(400);
});
