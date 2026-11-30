// معيار تمام المرحلة ٤ (بوابة ولي الأمر): مقفولة افتراضيًا (لحد المراجعة القانونية)، الدخول بلينك لمرة واحدة على إيميل الكارت،
// الرد على «ابعتلي لينك» مبيكشفش إذا الإيميل مسجل، والصفحة قراءة بس من غير أرقام تليفون. كل البيانات وهمية. مفيش شبكة.
import { env } from 'cloudflare:test';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runOutbox } from '../src/worker/outbox';
import { runJobs } from '../src/worker/jobs';
import { b64url } from '../src/shared/crypto';
import { ulid } from '../src/shared/ulid';
import { setGmailFetcher } from '../src/modules/email/connection';
import { PORTAL_COOKIE } from '../src/modules/portal/service';
import { createCard, frt, n, req as baseReq, resetFamilies } from './support/families-harness';
import { call, ORIGIN } from './support/harness';
import type { Env } from '../src/worker/env';
import type { Role } from '../src/contracts/types';

const key = b64url(new Uint8Array(32).fill(81));
const local: Env = { ...env, APP_ENV: 'local', INTEGRATION_ENC_KEY: key };
const req = (method: string, path: string, role: Role | null, body?: unknown) => baseReq(method, path, role, body, local);
const mails: string[] = [];
let seq = 900;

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
async function signIn(email: string) {
  expect((await portal('POST', '/portal/login', { email })).json).toEqual({ ok: true });
  await settle();
  const t = /\/portal\?t=([A-Za-z0-9._-]+)/.exec(mails.at(-1) ?? '')?.[1];
  expect(t).toBeTruthy();
  return t!;
}

beforeAll(resetFamilies);
beforeEach(async () => {
  mails.length = 0;
  await env.DB.batch(['gmail_credentials', 'jobs', 'event_handlers_done', 'events'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network forbidden'));
  setGmailFetcher(google);
});
afterEach(async () => {
  setGmailFetcher(undefined);
  await enable(false);
  try { expect(globalThis.fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); }
});

describe('بوابة ولي الأمر', () => {
  it('مقفولة افتراضيًا', async () => {
    expect((await portal('POST', '/portal/login', { email: 'x@example.test' })).status).toBe(404);
    expect((await portal('GET', '/portal/me')).status).toBe(404);
  });

  it('لينك لمرة واحدة ← جلسة كوكي، والصفحة من غير تليفونات، والإيميل الغلط بنفس الرد', async () => {
    await enable(true); await linkGmail();
    const c = await createCard('+1212555' + String(++seq).padStart(4, '0'), { email: 'Portal.Parent@example.test', parent_name: 'Amina Fake' });
    const at = new Date().toISOString();
    await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-12-01','2027-01-01','2026-12-05','USD',9000,0,9000,'open',?3,?3)").bind(ulid(), c.family.id, at).run();

    expect((await portal('POST', '/portal/login', { email: 'nobody@example.test' })).json).toEqual({ ok: true });
    await settle();
    expect(mails).toHaveLength(0);

    const t = await signIn('portal.parent@example.test');
    const v = await portal('POST', '/portal/verify', { t });
    expect(v.status).toBe(200);
    expect(v.setCookie).toMatch(new RegExp('^' + PORTAL_COOKIE + '=[^;]+; Path=/; Max-Age=\\d+; HttpOnly; Secure; SameSite=Lax$'));
    const cookie = v.setCookie!.split(';')[0]!;
    expect((await portal('POST', '/portal/verify', { t })).status).toBe(401); // مرة واحدة بس

    const me = await portal('GET', '/portal/me', undefined, cookie);
    expect(me.status).toBe(200);
    expect(me.json).toMatchObject({ parent_first_name: 'Amina', invoices: [{ currency: 'USD', total: 9000, balance: 9000, pay_url: null }] });
    expect(JSON.stringify(me.json)).not.toMatch(/\+1212|phone|email/i);
    expect(await n('SELECT COUNT(*) AS n FROM portal_sessions WHERE family_id = ?1', c.family.id)).toBe(1);
    expect(JSON.stringify(await env.DB.prepare('SELECT * FROM portal_sessions').all())).not.toContain(cookie.split('=')[1]!);

    // الكارت اتقفل (اتمسح أو اتخفى) ← الجلسة مبقتش شغالة
    await env.DB.prepare('UPDATE families SET deleted_at = ?2 WHERE id = ?1').bind(c.family.id, at).run();
    expect((await portal('GET', '/portal/me', undefined, cookie)).status).toBe(401);
  });

  it('منع إغراق الإيميل: لينك واحد كل دقيقتين للأسرة', async () => {
    await enable(true); await linkGmail();
    const c = await createCard('+1212555' + String(++seq).padStart(4, '0'), { email: 'flood@example.test' });
    for (let i = 0; i < 4; i++) await portal('POST', '/portal/login', { email: 'flood@example.test' });
    expect(await n('SELECT COUNT(*) AS n FROM portal_logins WHERE family_id = ?1', c.family.id)).toBe(1);
  });

  it('الخروج بيلغي الجلسة', async () => {
    await enable(true); await linkGmail();
    await createCard('+1212555' + String(++seq).padStart(4, '0'), { email: 'out@example.test' });
    const v = await portal('POST', '/portal/verify', { t: await signIn('out@example.test') });
    const cookie = v.setCookie!.split(';')[0]!;
    expect((await portal('POST', '/portal/logout', {}, cookie)).status).toBe(200);
    expect((await portal('GET', '/portal/me', undefined, cookie)).status).toBe(401);
  });
});
