// م185: إيميل الموظف إجباري + «نسيت كلمة السر» بالإيميل + قائمة سماح مستلمي staging + رفع لوجو الأكاديمية.
// كل البيانات وهمية، Gmail بـ fetch وهمي — مفيش أي اتصال حقيقي.
import { env } from 'cloudflare:test';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { runOutbox } from '../src/worker/outbox';
import { runJobs } from '../src/worker/jobs';
import { b64url } from '../src/shared/crypto';
import { setGmailFetcher } from '../src/modules/email/connection';
import { buildMime } from '../src/integrations/gmail';
import { frt, req as baseReq, resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import { ORIGIN } from './support/harness';
import type { Env } from '../src/worker/env';
import type { Role } from '../src/contracts/types';

const key = b64url(new Uint8Array(32).fill(71));
const local: Env = { ...env, APP_ENV: 'local', INTEGRATION_ENC_KEY: key };
const staging: Env = { ...local, APP_ENV: 'staging', STAGING_OUTBOUND_ENABLED: 'yes' };
const req = (method: string, path: string, role: Role | null, body?: unknown, e: Env = local) => baseReq(method, path, role, body, e);
const sent: { to: string; text: string }[] = [];

function decode(raw: string) {
  const mime = new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)));
  const [head, body] = mime.split('\r\n\r\n');
  const to = head!.split('\r\n').find((l) => l.startsWith('To: '))!.slice(4);
  const text = new TextDecoder().decode(Uint8Array.from(atob(body!.replace(/\r\n/g, '')), (ch) => ch.charCodeAt(0)));
  return { to, text };
}
async function google(url: string, init: RequestInit): Promise<Response> {
  const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  if (url.includes('oauth2.googleapis.com/token')) {
    const p = new URLSearchParams(String(init.body));
    if (p.get('grant_type') === 'authorization_code') return j({ refresh_token: 'fake-refresh', access_token: 'a', scope: 'https://www.googleapis.com/auth/gmail.send' });
    return j({ access_token: 'fake-access' });
  }
  if (url.includes('/messages/send')) { sent.push(decode(JSON.parse(String(init.body)).raw)); return j({ id: 'msg' + sent.length }); }
  return j({}, 404);
}
const jobs = async (e: Env) => { for (let i = 0; i < 4; i++) { await runOutbox(e, frt, new Date()); await runJobs(e, frt, new Date(), 20); } };

async function linkGmail(e: Env) {
  // ربط Gmail الوهمي (نفس خطوات الإعدادات). التشفير مربوط بـ APP_ENV — آخر ربط هو اللي بيشتغل، فكل اختبار بيربط على بيئته.
  setGmailFetcher(google);
  expect((await req('POST', '/email/connection/client', 'owner', { client_id: '123456789-abcdefghijklmnop.apps.googleusercontent.com', client_secret: 'FAKE-secret-123456', from_address: 'admin@wahyacademy.online', from_name: 'Wahy Academy' }, e)).status).toBe(200);
  const start = await req('POST', '/email/connection/start', 'owner', { redirect_uri: ORIGIN + '/' }, e);
  const state = new URL(start.json.url).searchParams.get('state')!;
  expect((await req('POST', '/email/connection/finish', 'owner', { code: 'fake-auth-code-1234', state }, e)).status).toBe(200);
  await jobs(e);
}
beforeAll(async () => {
  await resetFamilies();
  await env.DB.batch(['password_reset_codes', 'gmail_credentials', 'email_log', 'academy_assets', 'portal_logins'].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  await env.DB.prepare("DELETE FROM settings WHERE key IN ('academy.profile', 'email.staging_allowlist_extra')").run();
}, 120000);

describe('م185: staff email', () => {
  afterEach(() => { setGmailFetcher(undefined); vi.restoreAllMocks(); });

  it('create and update require a valid staff email', async () => {
    expect((await req('POST', '/users', 'owner', { name: 'Fake NoEmail', username: 'fake.noemail', role: 'sales', password: 'Fake-pass-1234' })).status).toBe(400);
    expect((await req('POST', '/users', 'owner', { name: 'Fake Bad', username: 'fake.badmail', email: 'not-an-email', role: 'sales', password: 'Fake-pass-1234' })).status).toBe(400);
    const ok = await req('POST', '/users', 'owner', { name: 'Fake With', username: 'fake.withmail', email: 'Fake.With@Example.Test', role: 'sales', password: 'Fake-pass-1234' });
    expect(ok.status).toBe(201);
    expect(ok.json.user.email).toBe('fake.with@example.test');
    // حساب قديم من غير إيميل: أي تعديل مرفوض لحد ما يتضاف الإيميل
    await env.DB.prepare("INSERT INTO users (id, name, username, password_hash, role, active, created_at, updated_at) VALUES ('u_legacy', 'Fake Legacy', 'u_legacy', 'x', 'sales', 1, '2026-01-01', '2026-01-01')").run();
    expect((await req('PATCH', '/users/u_legacy', 'owner', { name: 'Fake Legacy 2' })).status).toBe(400);
    const fixed = await req('PATCH', '/users/u_legacy', 'owner', { email: 'u_legacy@example.test' });
    expect(fixed.status).toBe(200);
    expect(fixed.json.user.email).toBe('u_legacy@example.test');
  });

  it('forgot-password: neutral reply, code emailed, code redeems, cooldown blocks a second send', async () => {
    await linkGmail(local);
    const spy = vi.fn(google); setGmailFetcher(spy);
    expect((await req('POST', '/auth/password-reset/request', null, { email: 'nobody@example.test' })).json).toEqual({ ok: true, registered: false }); // إيميل مش مسجل ← registered:false (طلب أحمد ٣ ديسمبر: تنبيه صريح)
    const before = sent.length;
    expect((await req('POST', '/auth/password-reset/request', null, { email: 'u_admin@example.test' })).json).toEqual({ ok: true, registered: true });
    await jobs(local);
    expect(sent.length).toBe(before + 1);
    expect(sent[sent.length - 1]!.to).toBe('u_admin@example.test');
    const code = /كود الاستعادة: ([23456789A-Z]{10})/.exec(sent[sent.length - 1]!.text)![1]!;
    expect((await req('POST', '/auth/password-reset/redeem', null, { username: 'u_admin', code: 'WRONGCODE1', password: 'Fake-new-pass-99' })).status).toBe(400);
    expect((await req('POST', '/auth/password-reset/redeem', null, { username: 'u_admin', code, password: 'Fake-new-pass-99' })).status).toBe(200);
    // cooldown: طلب تاني خلال ١٠ دقايق مبيبعتش إيميل جديد
    expect((await req('POST', '/auth/password-reset/request', null, { email: 'u_admin@example.test' })).json).toEqual({ ok: true, registered: true });
    await jobs(local);
    expect(sent.length).toBe(before + 1);
  });

  it('staging allow-list: blocked recipient gets a final staging_recipient_not_allowed, allow-listed gets the email', async () => {
    await linkGmail(staging);
    const spy = vi.fn(google); setGmailFetcher(spy);
    // أسرة/موظف بعنوان مش في القائمة — منع نهائي من غير أي نداء للمزود
    expect((await req('POST', '/auth/password-reset/request', null, { email: 'u_sales@example.test' }, staging)).json).toEqual({ ok: true, registered: true });
    await jobs(staging);
    const blocked = await env.DB.prepare("SELECT email_status, email_error FROM password_reset_codes WHERE user_id = 'u_sales' ORDER BY created_at DESC LIMIT 1").first<{ email_status: string; email_error: string }>();
    expect(blocked).toEqual({ email_status: 'failed', email_error: 'staging_recipient_not_allowed' });
    expect(sent.filter((m) => m.to === 'u_sales@example.test').length).toBe(0);
    // عنوان مسموح (فريق/اختبار) — يوصل فعلًا
    await env.DB.prepare("INSERT INTO users (id, name, username, email, password_hash, role, active, created_at, updated_at) VALUES ('u_qa', 'Fake QA', 'u_qa', 'ahmedprofservices@gmail.com', 'x', 'admin', 1, '2026-01-01', '2026-01-01') ON CONFLICT(id) DO NOTHING").run();
    expect((await req('POST', '/auth/password-reset/request', null, { email: 'ahmedprofservices@gmail.com' }, staging)).json).toEqual({ ok: true, registered: true });
    await jobs(staging);
    expect(sent.filter((m) => m.to === 'ahmedprofservices@gmail.com').length).toBe(1);
  });

  it('logo upload: owner only, magic-byte check, public serve, branding reads it, audit written', async () => {
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    expect((await req('POST', '/settings/academy/logo', 'admin', { data_base64: PNG })).status).toBe(403); // المالك بس
    expect((await req('POST', '/settings/academy/logo', 'owner', { data_base64: 'AAAA' })).status).toBe(400); // محتوى مش صورة
    const up = await req('POST', '/settings/academy/logo', 'owner', { data_base64: PNG });
    expect(up.status).toBe(200);
    expect(up.json.logo_url).toMatch(/^\/api\/assets\/academy-logo\/[0-9A-Z]{26}$/);
    const asset = await env.DB.prepare("SELECT mime, byte_size FROM academy_assets WHERE deleted_at IS NULL").first<{ mime: string; byte_size: number }>();
    expect(asset).toEqual({ mime: 'image/png', byte_size: 70 });
    const audit = await env.DB.prepare("SELECT 1 AS x FROM audit_log WHERE entity = 'academy_assets' AND action = 'upload'").first();
    expect(audit).toBeTruthy();
    const serve = await req('GET', up.json.logo_url.slice(4), null); // عام من غير جلسة
    expect(serve.status).toBe(200);
    const branding = await req('GET', '/portal/branding', null);
    expect(branding.status).toBe(200);
    expect(branding.json.logo_url).toBe(up.json.logo_url);
  });

  it('logo bigger than 64KB passes the route cap and serves back the exact bytes', async () => {
    // PNG حقيقي الحجم (~100KB): التوقيع + بيانات — بيعدي حد الـ 64KB العام بس تحت 512KB
    const png = new Uint8Array(100 * 1024);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (let i = 8; i < png.length; i++) png[i] = i % 251;
    let bin = ''; for (let o = 0; o < png.length; o += 8192) bin += String.fromCharCode(...png.subarray(o, o + 8192));
    const up = await req('POST', '/settings/academy/logo', 'owner', { data_base64: btoa(bin) });
    expect(up.status).toBe(200);
    const res = await call(frt, 'GET', up.json.logo_url, { role: undefined });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(png);
    // أكبر من 512KB مرفوض برسالة واضحة
    const big = new Uint8Array(600 * 1024); big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    let bin2 = ''; for (let o = 0; o < big.length; o += 8192) bin2 += String.fromCharCode(...big.subarray(o, o + 8192));
    const tooBig = await req('POST', '/settings/academy/logo', 'owner', { data_base64: btoa(bin2) });
    expect([400, 413]).toContain(tooBig.status); // body too large / image too large — رسالة واضحة في الحالتين
  });
});
