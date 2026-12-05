// قرار 5 ديسمبر 2026: المالك لازم يعدّي على كل بوابات القراءة المالية.
// عيب QA 5 ديسمبر: GET /billing/aging رجّع 403 للمالك، لأن المسار متسجل بمفتاح صلاحية
// billing.read وبوابة AC كانت بتقبل billing.recordPayment بس — فالحارس كان بيرفض الكل.
import { beforeAll, describe, expect, it } from 'vitest';
import { http, run } from './support/finance-routes';

const OTHER_ROLES = ['sales', 'marketing', 'coordinator', 'teacher'] as const;
const aging = (role: string) => http('GET', '/billing/aging?currency=USD&as_of=2026-12-05', { role: role as never });
const journal = (role: string) => http('GET', '/billing/ledger/journals/01ARZ3NDEKTSV4RRFFQ69G5FAV', { role: role as never });

// gateCtx بيتحقق من صف المستخدم الحقيقي (ledgerAuth)، فلازم كل دور يكون موجود في users.
beforeAll(async () => {
  const at = new Date().toISOString();
  for (const role of ['owner', 'sales', 'marketing', 'coordinator', 'teacher'] as const) {
    await run("INSERT INTO users(id,name,username,password_hash,role,active,created_at,updated_at) VALUES(?1,?2,?1,'x',?3,1,?4,?4)", 'u_' + role, 'Fake ' + role, role, at);
  }
});

describe('بوابات القراءة المالية: المالك دايمًا مسموح', () => {
  it('GET /billing/aging — المالك 200، وباقي الأدوار 403', async () => {
    expect((await aging('owner')).status).toBe(200);
    for (const role of OTHER_ROLES) expect((await aging(role)).status, role).toBe(403);
  });
  it('GET /billing/ledger/journals/:id — المالك مش 403، وباقي الأدوار 403', async () => {
    expect((await journal('owner')).status).not.toBe(403);
    for (const role of OTHER_ROLES) expect((await journal(role)).status, role).toBe(403);
  });
});
