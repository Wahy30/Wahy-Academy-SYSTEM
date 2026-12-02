// Audit 25 High 1 (verified at tip): changing a family's login email must kill old portal links and sessions.
// Failing-first for 0114 (portal_auth_version). Fictional data, no network.
import { env } from 'cloudflare:test';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { runOutbox } from '../src/worker/outbox';
import { runJobs } from '../src/worker/jobs';
import { b64url } from '../src/shared/crypto';
import { ulid } from '../src/shared/ulid';
import { setGmailFetcher } from '../src/modules/email/connection';
import { PORTAL_COOKIE } from '../src/modules/portal/service';
import { createCard, frt, req as baseReq, resetFamilies } from './support/families-harness';
import { call, ORIGIN } from './support/harness';
import type { Env } from '../src/worker/env';
import type { Role } from '../src/contracts/types';
const key = b64url(new Uint8Array(32).fill(83));
const local: Env = { ...env, APP_ENV: 'local', INTEGRATION_ENC_KEY: key };
const req = (method: string, path: string, role: Role | null, body?: unknown) => baseReq(method, path, role, body, local);
const mails: string[] = [];
let seq = 700;
async function google(url: string, init: RequestInit): Promise<Response> {
  const j = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
  if (url.includes('oauth2.googleapis.com/token')) {
    const p = new URLSearchParams(String(init.body));
    return j(p.get('grant_type') === 'authorization_code' ? { refresh_token: 'fake-refresh', scope: 'https://www.googleapis.com/auth/gmail.send' } : { access_token: 'fake-access' });
  }
  const raw = JSON.parse(String(init.body)).raw as string;
  const mime = new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)));
  mails.push(new TextDecoder().decode(Uint8Array.from(atob(mime.split('\r\n\r\n')[1]!.replace(/\r\n/g, '')), (ch) => ch.charCodeAt(0))));
  return j({ id: 'm' + mails.length });
}
const settle = async () => { for (let i = 0; i < 3; i++) { await runOutbox(local, frt, new Date()); await runJobs(local, frt, new Date(), 20); } };
async function enable(on: boolean) {
  await env.DB.prepare("DELETE FROM settings WHERE key = 'integrations.parent_portal_enabled'").run();
  if (on) await env.DB.prepare("INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES(?1,'integrations.parent_portal_enabled','1',?2,?2)").bind(ulid(), new Date().toISOString()).run();
}
async function linkGmail() {
  await req('POST', '/email/connection/client', 'owner', { client_id: '123456789-abcdefghijklmnop.apps.googleusercontent.com', client_secret: 'FAKE-secret-123456', from_address: 'academy@example.test' });
  const start = await req('POST', '/email/connection/start', 'owner', { redirect_uri: ORIGIN + '/' });
  await req('POST', '/email/connection/finish', 'owner', { code: 'fake-auth-code-1234', state: new URL(start.json.url).searchParams.get('state') });
  await settle();
}
const portal = async (method: string, path: string, body?: unknown, cookie?: string) => {
  const res = await call(frt, method, '/api' + path, { body, envOverride: local, headers: cookie ? { cookie } : {} });
  return { status: res.status, json: (await res.json().catch(() => null)) as any, setCookie: res.headers.get('set-cookie') };
};
async function requestLink(email: string) {
  expect((await portal('POST', '/portal/login', { email })).json).toEqual({ ok: true });
  await settle();
  const t = /\/portal\?t=([A-Za-z0-9._-]+)/.exec(mails.at(-1) ?? '')?.[1];
  expect(t).toBeTruthy();
  return t!;
}
// حقن وقت: نقدّم created_at عشان فترة التهدية (٢ دقيقة) متقطعش طلب اللينك التالي في الاختبار.
const ageLogins = () => env.DB.prepare('UPDATE portal_logins SET created_at = ?1').bind(new Date(Date.now() - 5 * 60_000).toISOString()).run();
async function patchEmail(familyId: string, email: string) {
  const card = (await req('GET', '/families/' + familyId, 'owner')).json;
  const r = await req('PATCH', '/families/' + familyId, 'owner', { email, expected_updated_at: card.family.updated_at });
  if (r.status !== 200) console.log('PATCHDBG', JSON.stringify(r.json));
  expect(r.status).toBe(200);
}
beforeAll(resetFamilies);
beforeEach(async () => {
  mails.length = 0;
  await env.DB.batch(['gmail_credentials', 'jobs', 'event_handlers_done', 'events', 'portal_sessions', 'portal_logins'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network forbidden'));
  setGmailFetcher(google);
});
afterEach(async () => {
  setGmailFetcher(undefined);
  await enable(false);
  vi.restoreAllMocks();
});
it('T1.1/T1.2: changing the login email kills unredeemed links and live sessions', async () => {
  await enable(true); await linkGmail();
  const c = await createCard('+1212570' + String(++seq).padStart(4, '0'), { email: 'old.parent@example.test', parent_name: 'Old Fake' });
  const t1 = await requestLink('old.parent@example.test');
  await ageLogins();
  const v = await portal('POST', '/portal/verify', { t: t1 });
  expect(v.status).toBe(200);
  const sessionCookie = v.setCookie!.split(';')[0]!;
  expect((await portal('GET', '/portal/me', undefined, sessionCookie)).status).toBe(200);
  // a second, unredeemed link is in flight when staff fix the address
  const t2 = await requestLink('old.parent@example.test');
  await patchEmail(c.family.id, 'new.parent@example.test');
  await settle();
  expect((await portal('POST', '/portal/verify', { t: t2 })).status).toBe(401); // old link dies
  expect((await portal('GET', '/portal/me', undefined, sessionCookie)).status).toBe(401); // old session dies
  // a fresh link to the new address works
  await ageLogins(); // خلّي آخر لينك عدّى فترة التهدية (حقن وقت اختبار)
  const t3 = await requestLink('new.parent@example.test');
  expect((await portal('POST', '/portal/verify', { t: t3 })).status).toBe(200);
});
it('PR39-b: a delayed/duplicate email-change event after a fresh link must not kill the new-version credentials', async () => {
  await enable(true); await linkGmail();
  const c = await createCard('+1212590' + String(++seq).padStart(4, '0'), { email: 'delay.parent@example.test', parent_name: 'Delay Fake' });
  const t1 = await requestLink('delay.parent@example.test');
  const v1 = await portal('POST', '/portal/verify', { t: t1 });
  expect(v1.status).toBe(200);
  const oldSession = v1.setCookie!.split(';')[0]!;
  await patchEmail(c.family.id, 'delay.new@example.test');
  await settle();
  expect((await portal('GET', '/portal/me', undefined, oldSession)).status).toBe(401); // الإصدار القديم مات
  await ageLogins();
  const t2 = await requestLink('delay.new@example.test'); // لينك جديد على الإصدار الجديد (لسه متفتحش)
  // حدث قديم متأخر/مكرر من الـ outbox بيوصل دلوقتي (بعد ما اللينك الجديد اتعمل)
  const at = new Date().toISOString();
  await env.DB.prepare("INSERT INTO events (id, name, payload_json, emitted_by, at, status, attempts, updated_at) VALUES (?1, 'family.updated', ?2, 'test', ?3, 'pending', 0, ?3)")
    .bind(ulid(), JSON.stringify({ familyId: c.family.id, fields: ['email'] }), at).run();
  await settle();
  const v2 = await portal('POST', '/portal/verify', { t: t2 }); // اللينك الجديد عايش
  expect(v2.status).toBe(200);
  const newSession = v2.setCookie!.split(';')[0]!;
  // وجلسة جديدة بتتعمل بعد الحدث المتأخر كمان مبتتقفلش
  const at2 = new Date().toISOString();
  await env.DB.prepare("INSERT INTO events (id, name, payload_json, emitted_by, at, status, attempts, updated_at) VALUES (?1, 'family.updated', ?2, 'test', ?3, 'pending', 0, ?3)")
    .bind(ulid(), JSON.stringify({ familyId: c.family.id, fields: ['email'] }), at2).run();
  await settle();
  expect((await portal('GET', '/portal/me', undefined, newSession)).status).toBe(200);
});
it('T1.3: a case-only email change keeps links and sessions alive', async () => {
  await enable(true); await linkGmail();
  const c = await createCard('+1212580' + String(++seq).padStart(4, '0'), { email: 'case.parent@example.test', parent_name: 'Case Fake' });
  const t = await requestLink('case.parent@example.test');
  const v = await portal('POST', '/portal/verify', { t });
  const sessionCookie = v.setCookie!.split(';')[0]!;
  await patchEmail(c.family.id, 'Case.Parent@example.test');
  expect((await portal('GET', '/portal/me', undefined, sessionCookie)).status).toBe(200);
});
