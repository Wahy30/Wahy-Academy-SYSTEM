// 7 ديسمبر 2026 (QA المحاسب): مفتاح المرتجعات كان صف خام في settings ومفيش مسار إداري يفتحه أو يقفله.
// بقى إعداد مسجل: يظهر في GET /settings/config?group=finance، بيتكتب بـPATCH بسبب مكتوب، والحارس بيتبعه.
import { beforeAll, describe, expect, it } from 'vitest';
import { req, resetFamilies } from './support/families-harness';

beforeAll(async () => { await resetFamilies(); });

const setting = async (role: 'owner' | 'admin' = 'owner') => {
  const r = await req('GET', '/settings/config?group=finance', role);
  expect(r.status).toBe(200);
  return r.json.settings.find((s: { key: string }) => s.key === 'finance.refunds_enabled');
};

describe('finance.refunds_enabled كإعداد مسجل', () => {
  it('بيظهر في قايمة إعدادات المالية بقيمته الافتراضية (مقفول)', async () => {
    expect(await setting()).toMatchObject({ key: 'finance.refunds_enabled', group: 'finance', default: false, value: false, customized: false });
  });

  it('بيتفتح ويتقفل من الـAPI بسبب مكتوب، والقيمة بتتقرا تاني من نفس المصدر', async () => {
    expect((await req('PATCH', '/settings/config/finance.refunds_enabled', 'owner', { value: true, expected_value: false, reason: 'فتح المرتجعات لاختبار المختبر' })).status).toBe(200);
    expect(await setting()).toMatchObject({ value: true, customized: true });
    // نسخة قديمة (expected_value غلط) بتترفض — مفيش كتابة عمياء.
    expect((await req('PATCH', '/settings/config/finance.refunds_enabled', 'owner', { value: false, expected_value: false, reason: 'قفل المرتجعات بعد الاختبار' })).status).toBe(409);
    expect((await req('PATCH', '/settings/config/finance.refunds_enabled', 'owner', { value: false, expected_value: true, reason: 'قفل المرتجعات بعد الاختبار' })).status).toBe(200);
    expect(await setting()).toMatchObject({ value: false, customized: true });
  });

  it('الحارس بيتبع المفتاح: المرتجعات مقفولة = 403 بسبب مفهوم', async () => {
    const r = await req('POST', '/billing/refund-approvals', 'owner', { payment_id: '01HZZZZZZZZZZZZZZZZZZZZZZZ', amount: 100, currency: 'USD', reason_code: 'other', allocations: [], idempotency_key: crypto.randomUUID(), requester_user_id: 'u_owner' });
    expect(r.status).toBe(403);
    expect(r.json.error.reason).toBe('refund_feature_disabled');
  });
});
