// سقف الترقيم والعدّ على السيرفر (طلب 5 ديسمبر 2026): أي limit جاي من العميل بيتقص لـ100،
// والقيم الغلط (صفر/سالب/نص/كسر) بتترفض، وقايمة المسودات بتبحث وتعدّ على السيرفر بنفس الفلتر.
// بيانات fictional وD1 محلي بس.
import { beforeAll, describe, expect, it } from 'vitest';
import { active, admin, ctx, env, jan, resetFamilies, run } from './support/accounting-review-2';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { createCard, req } from './support/families-harness';
import { ulid } from '../src/shared/ulid';

const at = jan.toISOString();
let phone = 4000;
const card = (name = 'Fake Cap Parent') => createCard('+1202555' + String(++phone), { parent_name: name });

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment'); }, 120000);

/** مسودة فاتورة حقيقية على أسرة باسم معروف — البحث بيتختبر على اسم الأسرة. */
async function draftFor(name: string) {
  const { family } = await card(name);
  const teacher = ulid(), child = ulid(), sub = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake cap teacher','male',600,?2,?2)", teacher, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake cap child',?3,?3)", child, family.id, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)", sub, child, family.id, teacher, at);
  const d = await createInvoiceDraft(ctx(admin, env.DB, jan), {
    family_id: family.id, period_start: '2026-01-01', period_end: '2026-02-01', due_date: '2026-01-05', currency: 'USD',
    discount: { mode: 'amount', value: 0 },
    lines: [{ subscription_id: sub, currency: 'USD', amount: 1000, discount: { mode: 'amount', value: 0 } }],
  });
  return { draft_id: d.draft_id as string, family: family.id, name };
}

describe('سقف الترقيم على السيرفر', () => {
  it('101 من العميل بيرجع 100 صف بالكتير، والعدّ الكلي بيقول الحقيقة', async () => {
    const { family } = await card();
    const stmts = [];
    for (let i = 0; i < 105; i++) stmts.push(env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,invoice_date,reference) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',500,0,500,'open',?3,?3,'2026-01-01',?4)").bind(ulid(), family.id, at, 'INV-' + String(i).padStart(8, '0')));
    await env.DB.batch(stmts);
    const r = await req('GET', '/billing/invoices?limit=101&count=1&family_id=' + family.id, 'owner');
    expect(r.status).toBe(200);
    expect(r.json.rows).toHaveLength(100);
    expect(r.json.next_cursor).toBeTruthy();
    expect(r.json.total).toBe(105);
    // السقف نفسه: 100 صف مسموح.
    expect((await req('GET', '/billing/invoices?limit=100&family_id=' + family.id, 'owner')).json.rows).toHaveLength(100);
  }, 120000);

  it('نفس السقف على المسودات وطلبات الدفع والمرتبات', async () => {
    for (const path of ['/billing/payment-requests?limit=101', '/billing/invoice-drafts?limit=101', '/billing/payroll?limit=101', '/billing/staff-payroll?limit=101', '/billing/payments?limit=101'])
      expect((await req('GET', path, 'owner')).status, path).toBe(200);
  }, 120000);

  it('limit الغلط بيترفض مش بيتقص', async () => {
    for (const raw of ['0', '-1', 'abc', '1.5', '01', '1e2', ''])
      expect((await req('GET', '/billing/invoices?limit=' + raw, 'owner')).status, raw).toBe(400);
    for (const raw of ['0', 'abc'])
      expect((await req('GET', '/billing/invoice-drafts?limit=' + raw, 'owner')).status, raw).toBe(400);
  }, 120000);
});

describe('قايمة المسودات: البحث والعدّ على السيرفر', () => {
  it('البحث باسم الأسرة بيرجع صفها بس، والعدّ بيتحسب على نفس الفلتر', async () => {
    const a = await draftFor('أسرة النور');
    await draftFor('أسرة القمر');
    const r = await req('GET', '/billing/invoice-drafts?q=' + encodeURIComponent('النور') + '&count=1', 'owner');
    expect(r.status).toBe(200);
    expect(r.json.rows.map((x: { id: string }) => x.id)).toEqual([a.draft_id]);
    expect(r.json.total).toBe(1);
    // بحث مالهوش نتيجة: صفر صف وصفر عدّ، مش «الصفحة المحمّلة».
    const none = await req('GET', '/billing/invoice-drafts?q=' + encodeURIComponent('مفيش كده') + '&count=1', 'owner');
    expect(none.json.rows).toEqual([]);
    expect(none.json.total).toBe(0);
  }, 120000);

  it('من غير باراميترز الشكل القديم زي ما هو: rows بس', async () => {
    const r = await req('GET', '/billing/invoice-drafts', 'owner');
    expect(r.status).toBe(200);
    expect(Object.keys(r.json)).toEqual(['rows']);
  }, 120000);

  it('باراميتر غلط بيترفض', async () => {
    for (const q of ['?x=1', '?q=', '?cursor=bad', '?count=2'])
      expect((await req('GET', '/billing/invoice-drafts' + q, 'owner')).status, q).toBe(400);
  }, 120000);
});
