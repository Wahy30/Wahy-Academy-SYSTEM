// قرار أحمد ٧ ديسمبر ٢٠٢٦ (بعد موافقته على التصميم): تصحيح حالة حصة اتسجلت غلط.
// التيست ده بيغطي بوابة المسار والتحقق من الحقول قبل أي قراءة للحصة (مسار النجاح محتاج تجهيز اشتراك وحصة، ومغطى في تيستات الحضور).
import { beforeAll, describe, expect, it } from 'vitest';
import { req, resetFamilies } from './support/families-harness';

const Z = '01HZZZZZZZZZZZZZZZZZZZZZZZ';
const uuid = () => crypto.randomUUID();
const correct = (role: Parameters<typeof req>[2], body: unknown) => req('POST', `/lessons/${Z}/status-correction`, role, body);
const valid = { expected_status: 'held', target_status: 'scheduled', reason_code: 'recorded_by_mistake', idempotency_key: uuid() };

beforeAll(async () => { await resetFamilies(); });

describe('lesson status correction route', () => {
  it('rejects roles without the all-scope attendance permission', async () => {
    for (const role of ['sales', 'marketing', 'teacher'] as const) expect((await correct(role, valid)).status).toBe(403);
  });
  it('validates the body before touching the lesson', async () => {
    expect((await correct('owner', { ...valid, target_status: 'held' })).status).toBe(400); // الرجوع لـscheduled بس
    expect((await correct('owner', { ...valid, expected_status: 'scheduled' })).status).toBe(400); // مش حالة تسجيل
    expect((await correct('owner', { ...valid, reason_code: 'because' })).status).toBe(400);
    expect((await correct('owner', { ...valid, reason_code: 'other', note: '' })).status).toBe(400); // other بلا سبب نصي
    expect((await correct('owner', { ...valid, idempotency_key: 'not-a-uuid' })).status).toBe(400);
  });
  it('answers 404 for a lesson that does not exist', async () => {
    expect((await correct('owner', valid)).status).toBe(404);
  });
});
