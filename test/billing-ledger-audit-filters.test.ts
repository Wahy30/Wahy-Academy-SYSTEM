// عيب QA R-49 (٩ ديسمبر ٢٠٢٦): سجل المراجعة `#/ledgerAudit` مكان فيه ولا فلتر ولا بحث — سجل بيتقرأ بالعين.
// الفلترة بقت على السيرفر على نفس المسار (مستخدم · نوع حدث · فترة بتواريخ القاهرة · بحث)، والعدّ بيتقاس
// على نفس الشرط اللي الصفحة بتقرا بيه (قاعدة ٨ ديسمبر ٢٠٢٦: لو الشرطين اختلفوا ولو بحرف، الرقم يبقى كداب).
import { beforeAll, describe, expect, it } from 'vitest';
import { cairoToday } from '../src/shared/time';
import { active, invoice, late } from './support/accounting-review-2';
import { createCard, req, resetFamilies } from './support/families-harness';

beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment'); });
type Ev = { id: string; entity: string; action: string; actor: string; actor_name: string | null; at: string; reference?: string | null };
const events = async (query: string, limit = 50) => {
  const r = await req('GET', '/billing/ledger/audit?limit=' + limit + query, 'owner');
  expect(r.status, query).toBe(200);
  return r.json as { events: Ev[]; total: number; next_cursor: string | null };
};
/** دفعة مسجلة على فاتورة جديدة — كل واحدة بتكتب صفوف audit (payments create + payment_allocations create). */
async function recordPayment(phone: string) {
  const { f, id } = await invoice((await createCard(phone)).family.id);
  const r = await req('POST', '/billing/payments', 'owner', { family_id: f, amount: 1000, currency: 'USD', paid_at: late, idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: id, amount: 1000 }] });
  expect(r.status).toBe(200);
  return id;
}

describe('فلاتر سجل المراجعة (R-49)', () => {
  it('نوع الحدث والمستخدم والفترة والبحث بيرجعوا نفس السجل مفلتر، والعدّ على المجموعة كلها', async () => {
    await recordPayment('+12025550191');
    await recordPayment('+12025550192');
    const src = await req('GET', '/billing/ledger/sources', 'owner'), inv = src.json.sources.find((s: { code: string }) => s.code === 'invoice');
    expect((await req('POST', '/billing/ledger/sources/invoice', 'owner', { active: !inv.active, expected_updated_at: inv.updated_at })).status).toBe(200);

    // كل السجل زي ما هو: فيه دفعات وفيه تغيير مصدر.
    const all = await events('');
    expect(all.events.some(e => e.entity === 'payments')).toBe(true);
    expect(all.events.some(e => e.entity === 'financial_source_types')).toBe(true);
    expect(all.total).toBeGreaterThanOrEqual(all.events.length);

    // نوع الحدث لوحده.
    const onlySources = await events('&entity=financial_source_types');
    expect(onlySources.events.length).toBeGreaterThan(0);
    expect(onlySources.events.every(e => e.entity === 'financial_source_types')).toBe(true);
    expect(onlySources.total).toBe(onlySources.events.length);

    // نرجّع المصدر لحالته: التستات اللي بعده بتسجّل دفعات، ومسار الفواتير لازم يكون شغال.
    const src2 = await req('GET', '/billing/ledger/sources', 'owner');
    const inv2 = src2.json.sources.find((s: { code: string }) => s.code === 'invoice');
    expect((await req('POST', '/billing/ledger/sources/invoice', 'owner', { active: inv.active, expected_updated_at: inv2.updated_at })).status).toBe(200);

    // المستخدم: اللي عمل الحركة، واللي ماعملش حاجة = صفر (مش كل السجل).
    const byOwner = await events('&actor=u_owner');
    expect(byOwner.events.length).toBeGreaterThan(0);
    expect(byOwner.events.every(e => e.actor === 'user:u_owner')).toBe(true);
    const byOther = await events('&actor=u_owner2');
    expect(byOther).toMatchObject({ events: [], total: 0 });

    // الفترة بتواريخ القاهرة: النهارده فيه الحركات، ويوم بعيد فاضي.
    const today = cairoToday(new Date());
    const todayEvents = await events('&from=' + today + '&to=' + today);
    expect(todayEvents.events.length).toBeGreaterThan(0);
    expect((await events('&from=2001-01-01&to=2001-01-02')).total).toBe(0);

    // البحث: بيدور في رقم الفاتورة ولقطات الحدث — والتوكن الوهمي بيرجع صفر مش السجل كله.
    const invoiceId = await recordPayment('+12025550193');
    const ref = (await req('GET', '/billing/invoices/' + invoiceId + '/document', 'owner')).json.invoice.reference as string;
    const searched = await events('&q=' + encodeURIComponent(ref));
    expect(searched.events.some(e => e.reference === ref)).toBe(true);
    expect((await events('&q=ZZ-NO-SUCH-EVENT')).total).toBe(0);

    // العدّ مش بيتبع الصفحة: صفحة واحدة بصف واحد، والإجمالي لسه عدد الدفعات كلها.
    const page1 = await events('&entity=payments', 1);
    expect(page1.events).toHaveLength(1);
    expect(page1.total).toBeGreaterThanOrEqual(2);
    expect(page1.next_cursor).toBeTruthy();
    const page2 = await req('GET', '/billing/ledger/audit?limit=1&entity=payments&after=' + encodeURIComponent(page1.next_cursor!), 'owner');
    expect(page2.status).toBe(200);
    expect(page2.json.events).toHaveLength(1);
    expect(page2.json.events[0].entity).toBe('payments');
    expect(page2.json.events[0].id).not.toBe(page1.events[0]!.id);
    expect(page2.json.total).toBe(page1.total);
  });

  it('فلتر غلط = 400 يسمّي الخانة، مش سجل فاضي يبان كأنه الحقيقة', async () => {
    for (const bad of ['&actor=nope', '&from=2026-02-30', '&to=30-02-2026', '&from=2026-05-02&to=2026-05-01', '&q=', '&entity=not_an_entity', '&entity=payments&entity_id=bad%20id']) {
      const r = await req('GET', '/billing/ledger/audit?limit=50' + bad, 'owner');
      expect(r.status, bad).toBe(400);
    }
    expect((await req('GET', '/billing/ledger/audit?limit=50&unknown=1', 'owner')).status).toBe(400);
  });

  it('قايمة المنفّذين للفلتر: أسماء من قاموس المستخدمين، وممنوعة على غير المالك والمحاسب', async () => {
    await recordPayment('+12025550194');
    const r = await req('GET', '/billing/ledger/audit/actors', 'owner');
    expect(r.status).toBe(200);
    const owner = r.json.actors.find((a: { value: string }) => a.value === 'u_owner');
    expect(owner).toMatchObject({ value: 'u_owner', name: 'Fake owner' });
    expect(owner.count).toBeGreaterThan(0);
    expect((await req('GET', '/billing/ledger/audit/actors', 'accountant')).status).toBe(200);
    for (const role of ['admin', 'sales', 'marketing', 'coordinator', 'teacher'] as const) {
      expect((await req('GET', '/billing/ledger/audit/actors', role)).status, role).toBe(403);
    }
  });
});
