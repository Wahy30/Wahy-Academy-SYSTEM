// ٨ ديسمبر ٢٠٢٦ — core/api: عشرة مواضع كانت بترمي خطأ من غير سبب (معطيات الطلب، الصلاحيات،
// حدود الأرقام، حساب المالك من حساب آلي). كل واحد بقى له سبب من القاموس.
import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { frt } from './support/families-harness';
import { call } from './support/harness';
import type { Env } from '../src/worker/env';
import type { Role } from '../src/contracts/types';

const staging: Env = { ...env, APP_ENV: 'staging' };
const production: Env = { ...env, APP_ENV: 'production' };
const hit = async (method: string, path: string, opts: { role?: Role | null; e?: Env } = {}) => {
  const res = await call(frt, method, '/api' + path, { role: opts.role ?? null, envOverride: opts.e ?? staging });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const reason = (r: { json: any }) => r.json?.error?.reason;

it('دفعات برّه المدى ← value_out_of_range', async () => {
  const r = await hit('POST', '/system/jobs/run-once?batches=0', { role: 'owner' });
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('value_out_of_range');
  expect(r.json.error.field).toBe('batches');
});

it('مسار ستيدج على الإنتاج ← staging_only', async () => {
  const r = await hit('POST', '/system/jobs/run-once', { role: 'owner', e: production });
  expect(r.status).toBe(404);
  expect(reason(r)).toBe('staging_only');
});

it('مؤشر صفحة طويل ← field_invalid_format على الخانة', async () => {
  const r = await hit('GET', '/system/outbox/dead?after=' + 'x'.repeat(130), { role: 'admin' });
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('field_invalid_format');
  expect(r.json.error.field).toBe('after');
});

it('معطيات مش مقبولة في العنوان ← query_invalid', async () => {
  const r = await hit('GET', '/settings/config?group=a&group=b', { role: 'owner' });
  expect(r.status).toBe(400);
  expect(reason(r)).toBe('query_invalid');
});

it('دور مش مسموح ← not_permitted', async () => {
  const r = await hit('POST', '/system/outbox/ev_1/requeue', { role: 'coordinator' });
  expect([401, 403]).toContain(r.status);
  expect(reason(r)).toBe('not_permitted');
});

it('من غير جلسة ← sign_in_again', async () => {
  const r = await hit('GET', '/auth/me');
  expect([401, 403]).toContain(r.status);
  expect(reason(r)).toBe('sign_in_again');
});
