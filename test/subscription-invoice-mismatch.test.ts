// Q51 (قرار المنسق 5 ديسمبر 2026): كشف عدم تطابق اتفاق الاشتراك مع فاتورة قائمة غير مسددة.
// الكشف قراءة بحتة: مفيش كتابة، ومفيش تعديل أو إلغاء لفاتورة معتمدة، ومفيش أي حركة فلوس تلقائية.
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import { invoiceMismatches } from '../src/modules/billing/invoice-mismatch';
import { ulid } from '../src/shared/ulid';
import { createCard, req, resetFamilies } from './support/families-harness';

const at = '2026-11-15T12:00:00.000Z';
const stmt = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args);
const run = (sql: string, ...args: unknown[]) => stmt(sql, ...args).run();
const snapshot = async () => Promise.all(['invoices', 'invoice_lines', 'subscriptions'].map(async t => (await stmt('SELECT * FROM ' + t + ' ORDER BY id').all()).results));

// الفواتير وسطورها بتتشال الأول: سطور الفاتورة بتشاور على الاشتراك، وresetFamilies بيمسح الاشتراكات.
beforeEach(async () => { await env.DB.batch([env.DB.prepare('DELETE FROM invoice_lines'), env.DB.prepare('DELETE FROM invoices')]); await resetFamilies(); });

let seq = 0;
async function seedFamily() {
  seq += 1;
  const family = (await createCard('+1202555' + String(190 + seq).padStart(4, '0'))).family.id as string;
  const teacher = ulid(), child = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake teacher','male',600,?2,?2)", teacher, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake child',?3,?3)", child, family, at);
  return { family, teacher, child };
}
async function seedSubscription(family: string, teacher: string, child: string, agreed: number) {
  const id = ulid();
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',?5,'USD','2026-01-01','Africa/Cairo',?6,?6)", id, child, family, teacher, agreed, at);
  return id;
}
async function seedInvoice(family: string, subscription: string, amount: number, status: 'open' | 'partial' | 'paid') {
  const invoice = ulid();
  await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-05','USD',?3,0,?3,?4,?5,?5)", invoice, family, amount, status, at);
  await run("INSERT INTO invoice_lines(id,invoice_id,subscription_id,currency,amount,discount_amount,created_at,updated_at) VALUES(?1,?2,?3,'USD',?4,0,?5,?5)", ulid(), invoice, subscription, amount, at);
  return invoice;
}

describe('Q51: subscription agreement vs an unpaid invoice', () => {
  it('flags an open or partially paid invoice whose amount differs from the agreement', async () => {
    const { family, teacher, child } = await seedFamily();
    const sub = await seedSubscription(family, teacher, child, 6000);
    const open = await seedInvoice(family, sub, 5000, 'open');
    const partial = await seedInvoice(family, sub, 4000, 'partial');
    const mismatches = await invoiceMismatches(env.DB, { subscriptionId: sub });
    expect(mismatches.map(m => [m.invoice_id, m.agreed_amount, m.invoiced_amount])).toEqual([[open, 6000, 5000], [partial, 6000, 4000]]);
    expect(mismatches[0]!.currency).toBe('USD');
    expect(mismatches[0]!.invoice_status).toBe('open');
  });

  it('ignores a matching amount, a paid invoice and another family', async () => {
    const a = await seedFamily(), b = await seedFamily();
    const subA = await seedSubscription(a.family, a.teacher, a.child, 6000);
    await seedInvoice(a.family, subA, 6000, 'open');
    await seedInvoice(a.family, subA, 4500, 'paid');
    const subB = await seedSubscription(b.family, b.teacher, b.child, 6000);
    await seedInvoice(b.family, subB, 3000, 'open');
    expect(await invoiceMismatches(env.DB, { subscriptionId: subA })).toEqual([]);
    expect((await invoiceMismatches(env.DB, { familyId: a.family }))).toEqual([]);
    const familyB = await invoiceMismatches(env.DB, { familyId: b.family });
    expect(familyB.map(m => m.subscription_id)).toEqual([subB]);
  });

  it('never writes: detection leaves invoices, lines and subscriptions untouched', async () => {
    const { family, teacher, child } = await seedFamily();
    const sub = await seedSubscription(family, teacher, child, 6000);
    await seedInvoice(family, sub, 5000, 'open');
    const before = await snapshot();
    await invoiceMismatches(env.DB, { subscriptionId: sub });
    await invoiceMismatches(env.DB, { familyId: family });
    expect(await snapshot()).toEqual(before);
  });

  it('reaches the subscription detail for money readers only', async () => {
    const { family, teacher, child } = await seedFamily();
    const sub = await seedSubscription(family, teacher, child, 6000);
    const invoice = await seedInvoice(family, sub, 5000, 'open');
    const owner = await req('GET', `/subscriptions/${sub}`, 'owner');
    expect(owner.status).toBe(200);
    expect(owner.json.invoice_mismatch).toMatchObject([{ invoice_id: invoice, agreed_amount: 6000, invoiced_amount: 5000 }]);
    // التنسيق مابيشوفش الفلوس: الحقل بيغيب خالص بدل ما يتبعت صفر أو رقم مقطوع
    const coordinator = await req('GET', `/subscriptions/${sub}`, 'coordinator');
    expect(coordinator.status).toBe(200);
    expect(coordinator.json).not.toHaveProperty('invoice_mismatch');
  });
});
