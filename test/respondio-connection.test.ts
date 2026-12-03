// Q43 (أحمد، ٢٩ نوفمبر ٢٠٢٦ — CLAUDE.md v2.3): ربط respond.io من شاشة الإعدادات — المالك بس، write-only، مشفر، الاختبار job.
// كل القيم وهمية. مفيش شبكة: الـ fetch الحقيقي ممنوع، وrespond.io بيتحقن fetch وهمي.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildRuntime } from '../src/worker/registry';
import { MODULES } from '../src/worker/modules';
import { runJobs } from '../src/worker/jobs';
import { b64url } from '../src/shared/crypto';
import { setRespondioFetcher, stagingWhatsAppWrap, storedClient, STAGING_WHATSAPP_ALLOWLIST } from '../src/modules/conversations/connection';
import { call, count } from './support/harness';
import { resetFamilies } from './support/families-harness';
import type { Env } from '../src/worker/env';

const path = '/api/conversations/connection';
const key = b64url(new Uint8Array(32).fill(41));
const local: Env = { ...env, APP_ENV: 'local', INTEGRATION_ENC_KEY: key };
const token = 'fictional-respondio-token-123', hook = 'fictional-webhook-signing-key-456';
const rt = buildRuntime(MODULES);
const request = (method: string, p = path, body?: unknown, over: Partial<Parameters<typeof call>[3]> = {}) => call(rt, method, p, { role: 'owner', body, envOverride: local, ...over });
const row = () => env.DB.prepare("SELECT * FROM respondio_credentials WHERE id = 'respondio'").first<Record<string, unknown>>();
const everything = async () => JSON.stringify(await Promise.all(['audit_log', 'jobs', 'events', 'settings', 'respondio_credentials'].map((t) => env.DB.prepare('SELECT * FROM ' + t).all())));
const calls: string[] = [];

beforeEach(async () => {
  await resetFamilies();
  calls.length = 0;
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('network forbidden'));
  setRespondioFetcher(async (url, init) => {
    calls.push(`${init.method} ${url}`);
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer ' + token);
    return new Response(JSON.stringify({ items: [{ id: 77, source: 'whatsapp', name: 'Fake channel' }] }), { status: 200 });
  });
});
afterEach(() => {
  setRespondioFetcher(undefined);
  try { expect(globalThis.fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); }
});

it('كل routes الربط للمالك بس — الإدارة وباقي الأدوار والـ service tokens مرفوضين', async () => {
  const ops = [['GET', path, undefined], ['POST', path, { api_token: token }], ['POST', path + '/test', {}], ['DELETE', path, {}]] as const;
  for (const [method, p, body] of ops) {
    for (const role of ['admin', 'marketing', 'sales', 'teacher', 'coordinator'] as const) expect((await request(method, p, body, { role })).status).toBe(403);
    expect((await request(method, p, body, { role: undefined, token: 'settings.manage' })).status).toBe(403);
    expect((await request(method, p, body, { role: undefined })).status).toBe(401);
  }
  expect(await row()).toBeNull();
});

it('الحفظ write-only: مشفر في D1 (v1.)، والقيمة مبترجعش ولا بتتكتب في audit/jobs/events', async () => {
  expect((await request('POST', path, { api_token: token, unexpected: 'x' })).status).toBe(400);
  expect((await request('POST', path, { api_token: token }, { envOverride: { ...local, INTEGRATION_ENC_KEY: undefined } })).status).toBe(409);
  const saved = await request('POST', path, { api_token: token, webhook_key: hook, channel_id: 77, business_number: '+201000000001', sending_enabled: true });
  expect(saved.status).toBe(200);
  const v = (await saved.json()) as Record<string, unknown>;
  expect(v).toMatchObject({ configured: true, has_api_token: true, has_webhook_key: true, channel_id: 77, sending_enabled: true, test_status: 'not_tested', webhook_path: '/api/webhooks/respondio' });
  expect(JSON.stringify(v)).not.toContain(token);
  const r = await row();
  expect(r!.api_token_ciphertext).toMatch(/^v1\./);
  expect(r!.webhook_key_ciphertext).toMatch(/^v1\./);
  const all = await everything();
  expect(all).not.toContain(token);
  expect(all).not.toContain(hook);
  expect(await count("SELECT COUNT(*) AS n FROM audit_log WHERE entity = 'respondio_credentials'")).toBeGreaterThan(0);
  const g = await (await request('GET')).json();
  expect(JSON.stringify(g)).not.toContain(token);
  // التعديل من غير توكن جديد بيحتفظ بالقديم.
  expect((await request('POST', path, { lifecycle_sync: true })).status).toBe(200);
  expect((await row())!.api_token_ciphertext).toBe(r!.api_token_ciphertext);
});


it('staging: قائمة السماح — إرسال واتساب لأرقام أحمد الاتنين بس، وأي رقم تاني بيتمنع نهائيًا من غير ما respond.io يتنادى (قرار أحمد ٢:٣١/٢:٣٣ ص)', async () => {
  const staging: Env = { ...local, APP_ENV: 'staging', STAGING_OUTBOUND_ENABLED: 'yes' };
  const saved = await request('POST', path, { api_token: token, channel_id: 77, sending_enabled: true }, { envOverride: staging }); // الحفظ بنفس البيئة: التشفير بيشتق من APP_ENV
  expect(saved.status).toBe(200);
  const c = await storedClient(staging);
  expect(c).not.toBeNull();
  expect(STAGING_WHATSAPP_ALLOWLIST).toEqual(['+201043183391', '+201062040181']);
  // رقم عشوائي من بيانات الاختبار: منع نهائي من غير أي اتصال خارجي
  await expect(c!.client.sendMessage('+20155550100', { type: 'text', text: 'x' })).rejects.toMatchObject({ code: 'recipient_not_allowed', retryable: false });
  await expect(c!.client.sendMessage('+12125550143', { type: 'whatsapp_template', name: 't', languageCode: 'ar' })).rejects.toMatchObject({ code: 'recipient_not_allowed' });
  expect(calls.filter((x) => x.includes('/message'))).toHaveLength(0);
  // الرقمين المسموحين بيوصلوا فعلًا
  for (const phone of STAGING_WHATSAPP_ALLOWLIST) await c!.client.sendMessage(phone, { type: 'text', text: 'x' });
  expect(calls.filter((x) => x.includes('/message'))).toHaveLength(2);
});

it('staging: مزامنة المرحلة (updateLifecycle) ورا نفس قائمة السماح — رقم غريب بيتمنع نهائيًا من غير ما respond.io يتنادى (Dot 15)', async () => {
  const staging: Env = { ...local, APP_ENV: 'staging', STAGING_OUTBOUND_ENABLED: 'yes' };
  expect((await request('POST', path, { api_token: token, channel_id: 77, sending_enabled: true, lifecycle_sync: true }, { envOverride: staging })).status).toBe(200);
  const c = await storedClient(staging);
  expect(c).not.toBeNull();
  await expect(c!.client.updateLifecycle('+20155550100', 'مشترك')).rejects.toMatchObject({ code: 'recipient_not_allowed', retryable: false });
  expect(calls.filter((x) => x.includes('/lifecycle/'))).toHaveLength(0); // صفر نداءات خارجية
  await c!.client.updateLifecycle('+201043183391', 'مشترك');
  expect(calls.filter((x) => x.includes('/lifecycle/update'))).toHaveLength(1);
});

it('production: القائمة المثبتة staging-only — عميل الإنتاج من غير wrap، وأي رقم بيعدي (محاكاة وضع الإنتاج)', async () => {
  const prod: Env = { ...local, APP_ENV: 'production' };
  expect((await request('POST', path, { api_token: token, channel_id: 77, sending_enabled: true, lifecycle_sync: true }, { envOverride: prod })).status).toBe(200);
  const c = await storedClient(prod);
  expect(c).not.toBeNull();
  await c!.client.sendMessage('+20155550100', { type: 'text', text: 'x' });
  await c!.client.updateLifecycle('+20155550100', 'مشترك');
  expect(calls.filter((x) => x.includes('/message'))).toHaveLength(1);
  expect(calls.filter((x) => x.includes('/lifecycle/update'))).toHaveLength(1);
});

it('قائمة فاضية بتمنع كل حاجة — حتى رقمي QA (القاعدة default-deny)', async () => {
  const base = { sendMessage: async () => ({ messageId: '1' }), updateLifecycle: async () => {} } as never;
  const wrapped = stagingWhatsAppWrap(base, []);
  await expect(wrapped.sendMessage('+201043183391', { type: 'text', text: 'x' })).rejects.toMatchObject({ code: 'recipient_not_allowed' });
  await expect(wrapped.updateLifecycle('+201043183391', 'x')).rejects.toMatchObject({ code: 'recipient_not_allowed' });
});

it('اختبار الاتصال job بعد الطلب (مفيش اتصال جوه الطلب)، والنتيجة بتظهر في الحالة؛ الفصل بيمسح القيم', async () => {
  expect((await request('POST', path + '/test', {})).status).toBe(409);
  await request('POST', path, { api_token: token, channel_id: 77 });
  const q = await request('POST', path + '/test', {});
  expect(q.status).toBe(202);
  await runJobs(local, rt, new Date());
  expect(calls).toEqual(['GET https://api.respond.io/v2/space/channel?limit=20']);
  expect(((await (await request('GET')).json()) as { test_status: string }).test_status).toBe('connected');
  // قناة مش موجودة ← failed بكود ثابت.
  await request('POST', path, { channel_id: 99 });
  await request('POST', path + '/test', {});
  await runJobs(local, rt, new Date());
  expect(await (await request('GET')).json()).toMatchObject({ test_status: 'failed', test_error: 'channel_not_found' });
  const d = await request('DELETE', path, {});
  expect(d.status).toBe(200);
  const r = await row();
  expect(r!.api_token_ciphertext).toBeNull();
  expect(r!.sending_enabled).toBe(0);
});
