// قرار المالك ٨ ديسمبر ٢٠٢٦: فروع الحفظ الاحتياطية بتاخد نصها من القاموس الواحد، والسبب بيوصف الحالة بدقة.
import { beforeEach, expect, it } from 'vitest';
import { REASON_TEXT } from '../src/shared/reason-text';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeEach(resetFamilies);

const teacher = (body: Record<string, unknown>) => req('POST', '/teachers', 'admin', { gender: 'female', subjects: ['tajweed'], languages: ['ar'], max_weekly_minutes: 600, ...body });

it('سعر تاني بنفس التاريخ والعملة ← سبب «السعر موجود» ونصه العربي', async () => {
  const created = await teacher({ name: 'Fake Rate Teacher' });
  expect(created.status).toBe(201);
  const id = created.json.teacher.id as string;
  const rate = { rate_per_hour: 15000, currency: 'EGP', effective_from: '2026-05-01' };
  expect((await req('POST', '/teachers/' + id + '/rates', 'admin', rate)).status).toBe(201);
  const r = await req('POST', '/teachers/' + id + '/rates', 'admin', rate);
  expect(r.status).toBe(409);
  expect(r.json).toMatchObject({ error: { code: 'conflict', reason: 'teacher_rate_exists', message: REASON_TEXT.teacher_rate_exists } });
});

it('يوزر مربوط بمدرس تاني ← سبب «اليوزر مربوط» ونصه العربي', async () => {
  expect((await teacher({ name: 'Fake Link Teacher A', user_id: 'u_teacher' })).status).toBe(201);
  const r = await teacher({ name: 'Fake Link Teacher B', user_id: 'u_teacher' });
  expect(r.status).toBe(409);
  expect(r.json).toMatchObject({ error: { code: 'conflict', reason: 'teacher_user_already_linked', message: REASON_TEXT.teacher_user_already_linked } });
});
