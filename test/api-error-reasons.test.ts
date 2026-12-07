// دفعة رسائل الخطأ ١ (قرار أحمد 4 Dec 2026): رد الخطأ بيحمل كود سبب منظم (+ اسم الحقل للتحقق) عشان الواجهة تقول
// إيه اللي حصل وخطوة الإصلاح بالعربي. البيانات وهمية.
import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { ApiError } from '../src/contracts/api';
import { normalizedText } from '../src/shared/text';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { internalReason } from '../src/worker/app';
import { call, testRuntime } from './support/harness';
import { sctx } from './support/finance-routes';
import { seedUser } from './support/auth-harness';

const rt = testRuntime();
const caught = async (f: () => Promise<unknown> | unknown): Promise<ApiError> => {
  try { await f(); } catch (e) { return e as ApiError; }
  throw new Error('expected a throw');
};

it('403 من الراوتر بيوصل للواجهة بكود not_permitted', async () => {
  const r = await call(rt, 'GET', '/api/billing/ledger/periods/2026-05', { role: 'teacher' });
  expect(r.status).toBe(403);
  expect(await r.json()).toMatchObject({ error: { code: 'forbidden', reason: 'not_permitted' } });
  expect(env.DB).toBeDefined();
});

it('409 إقفال الشهر بيحمل period_changed (حد تاني غيّر الحالة)', async () => {
  const u = await seedUser('owner');
  const e = await caught(() => changePeriodLock(sctx({ kind: 'user', userId: u.id, role: 'owner' }), { period: '2026-05', action: 'close', expected_version: 7, expected_locked: false }));
  expect(e).toMatchObject({ code: 'conflict', reasonCode: 'period_changed' });
});

it('التحقق المشترك بيرجع كود سبب واسم الحقل من غير نص داخلي على الشاشة', async () => {
  const missing = await caught(() => normalizedText(undefined, 'name', 120, true));
  expect(missing).toMatchObject({ code: 'validation', reasonCode: 'field_required', field: 'name' });
  const long = await caught(() => normalizedText('ا'.repeat(130), 'name', 120, true));
  expect(long).toMatchObject({ code: 'validation', reasonCode: 'field_too_long', field: 'name' });
  const bad = await caught(() => normalizedText('abc\u0000', 'name', 120, true));
  expect(bad).toMatchObject({ code: 'validation', reasonCode: 'field_invalid_format', field: 'name' });
});

it('سبب الخطأ الداخلي بيفرق بين قراءة وكتابة (قرار ٧ ديسمبر ٢٠٢٦)', () => {
  expect(internalReason('GET')).toBe('read_failed');
  expect(internalReason('HEAD')).toBe('read_failed');
  expect(internalReason('POST')).toBe('unexpected');
  expect(internalReason('PATCH')).toBe('unexpected');
});

it('أي خطأ داخلي بياخد سبب unexpected من غير ما نعدّل كل موضع', () => {
  expect(new ApiError('internal', 'boom').reasonCode).toBe('unexpected');
  expect(new ApiError('conflict', 'x').reasonCode).toBeUndefined();
});

it('رد الخطأ العادي من غير سبب بيفضل زي ما هو (توافق خلفي)', async () => {
  const r = await call(rt, 'GET', '/api/billing/ledger/periods/2026-05', { role: 'owner' });
  const body = await r.json() as { error: { code: string; reason?: string } };
  expect(['conflict', 'forbidden']).toContain(body.error.code);
});
