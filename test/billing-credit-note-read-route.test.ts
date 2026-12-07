// 7 ديسمبر 2026 (ميوس): المذكرة الدائنة كانت بتتكتب ومفيش مسار يقراها بالمعرّف.
// التست ده بيقفل على تسجيل المسار وبوابته؛ محتوى المذكرة نفسه متغطّى في billing-credit-notes.
import { beforeAll, describe, expect, it } from 'vitest';
import { req, resetFamilies } from './support/families-harness';

beforeAll(async () => { await resetFamilies(); });
const MISSING = '01HZZZZZZZZZZZZZZZZZZZZZZZ';

describe('GET /billing/credit-notes/:id', () => {
  it.each(['teacher', 'sales', 'marketing'] as const)('%s ممنوع من قراءة مذكرة دائنة', async (role) => {
    expect((await req('GET', `/billing/credit-notes/${MISSING}`, role)).status).toBe(403);
  });
  it('مالك على مذكرة مش موجودة: 409 برسالة مفهومة، مش 404 صامت ولا 200 فاضي', async () => {
    const r = await req('GET', `/billing/credit-notes/${MISSING}`, 'owner');
    expect(r.status).toBe(409);
    expect(r.json.error).toMatchObject({ code: 'conflict', reason: 'invalid_state' });
  });
});
