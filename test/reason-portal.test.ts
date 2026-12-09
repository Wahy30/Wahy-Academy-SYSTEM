// ٨ ديسمبر ٢٠٢٦ — بوابة الأهل: ١١ موضع كانوا بيرموا خطأ من غير سبب منظم (نص إنجليزي أو نص عام)،
// فالشاشة كانت بتقول نص الكود مش السبب. كل موضع بقى له سبب، ونصه العربي من القاموس الواحد.
import { env } from 'cloudflare:test';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createCard, frt, resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import type { Env } from '../src/worker/env';
import type { Role } from '../src/contracts/types';

const staging: Env = { ...env, APP_ENV: 'staging' };
const production: Env = { ...env, APP_ENV: 'production' };
const hit = async (method: string, path: string, opts: { e?: Env; role?: Role | null; body?: unknown; cookie?: string } = {}) => {
  const res = await call(frt, method, '/api' + path, { body: opts.body, envOverride: opts.e ?? staging, role: opts.role ?? null, headers: opts.cookie ? { cookie: opts.cookie } : {} });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const reason = (r: { json: any }) => r.json?.error?.reason;
const portalSwitch = (on: boolean) => on
  ? env.DB.prepare("INSERT INTO settings(id,key,value_json,created_at,updated_at) VALUES('s_portal','integrations.parent_portal_enabled','1',?1,?1)").bind(new Date().toISOString()).run()
  : env.DB.prepare("DELETE FROM settings WHERE key = 'integrations.parent_portal_enabled'").run();

beforeAll(async () => { await resetFamilies(); await portalSwitch(false); });
afterAll(async () => { await env.DB.prepare('DELETE FROM portal_sessions').run(); await portalSwitch(false); });

it('البوابة مقفولة ← portal_unavailable', async () => {
  const r = await hit('GET', '/portal/me');
  expect(r.status).toBe(404);
  expect(reason(r)).toBe('portal_unavailable');
});

it('جلسة منتهية والباب مفتوح ← portal_sign_in_again', async () => {
  await portalSwitch(true);
  const r = await hit('GET', '/portal/me');
  await portalSwitch(false);
  expect(r.status).toBe(401);
  expect(reason(r)).toBe('portal_sign_in_again');
});

it('إيميل مش في شكله ← email_invalid', async () => {
  await portalSwitch(true);
  const r = await hit('POST', '/portal/login', { body: { email: 'not-an-email' } });
  await portalSwitch(false);
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('email_invalid');
});

it('شاشة المعاينة على غير ستيدج ← staging_only', async () => {
  const r = await hit('POST', '/portal/preview', { e: production, role: 'owner', body: {} });
  expect(r.status).toBe(404);
  expect(reason(r)).toBe('staging_only');
});

it('معاينة بدور غير المالك ← not_permitted', async () => {
  const r = await hit('POST', '/portal/preview', { role: 'admin', body: {} });
  expect([401, 403]).toContain(r.status);
  expect(reason(r)).toBe('not_permitted');
});

it('معاينة بـ family_id مش نص ← field_invalid_format على الخانة', async () => {
  const r = await hit('POST', '/portal/preview', { role: 'owner', body: { family_id: 123 } });
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('field_invalid_format');
  expect(r.json.error.field).toBe('family_id');
});

it('مفيش أسرة تجريبية للمعاينة ← staging_family_missing', async () => {
  const c = await createCard('+12125550977', { email: 'real.parent@gmail.com' }); // إيميل حقيقي، مش example.com/test
  const r = await hit('POST', '/portal/preview', { role: 'owner', body: { family_id: c.family.id } });
  expect(r.status).toBe(404);
  expect(reason(r)).toBe('staging_family_missing');
});
