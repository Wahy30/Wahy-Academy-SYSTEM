// قرار 7 ديسمبر 2026 (مراجعة أودو 19): إثبات الزحزحة والتأجيل هو **سجل التأجيل نفسه**، مش حالة القفل الحالية.
// المستند اللي اتزحزح أو اتأجل بشكل مشروع وقت القفل مينفعش يبقى تعارض لما الشهر يتفتح تاني — نفس المستند، من غير ما حد يلمسه.
// الشرط الأساسي اللي بيمنع الغلط: المبلغ والعملة والطرف والحساب. التاريخ مينفعش يبقى هو اللي يعمل تعارض.
import { expect, it } from 'vitest';
import { active, admin, ctx, env, issues, jan, journal, owner, run, stmt, ulid } from './support/accounting-review-2';
import { createCard, resetFamilies } from './support/families-harness';
import { issueInvoice } from '../src/modules/billing/invoice-issuance';
import { backfillLedgerSource, readPostingDeferrals } from '../src/modules/billing/ledger-reconciliation';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { buildRuntime } from '../src/worker/registry';
import { dispatchEvent } from '../src/worker/outbox';
import { def, module } from '../src/modules/billing/module';
import { module as chatterModule } from '../src/modules/chatter/module';

// القيد بيتكتب من حدث الإصدار (نفس مسار الإنتاج)، مش من دالة الإصدار نفسها.
const rt = buildRuntime([module, chatterModule]);
async function fire(name: string) {
  const e = await stmt('SELECT id FROM events WHERE name=?1 ORDER BY id DESC LIMIT 1', name).first<{ id: string }>();
  if (!e) throw Error('missing event ' + name);
  await dispatchEvent(env, rt, e.id, new Date('2026-01-15T12:00:00.000Z'));
}

const invoiceInput = (family: string, sub: string, invoiceDate: string) => ({
  family_id: family, period_start: '2025-11-01', period_end: '2025-12-01', due_date: '2025-11-25',
  invoice_date: invoiceDate, currency: 'USD' as const, subtotal: 1000, discount_total: 100, total: 900,
  idempotency_key: crypto.randomUUID(), lines: [{ subscription_id: sub, currency: 'USD' as const, amount: 1000, discount_amount: 100 }],
});

it('زحزحة الفاتورة وتأجيل الدفعة بيفضلوا مطابقين بعد فتح الشهر تاني', async () => {
  const at = jan.toISOString();
  await resetFamilies();
  await active('invoice', 'payment');
  const family = (await createCard('+12125550187')).family.id;
  const teacher = ulid(), child = ulid(), sub = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake evidence teacher','male',600,?2,?2)", teacher, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake evidence child',?3,?3)", child, family, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2025-11-01','Africa/Cairo',?5,?5)", sub, child, family, teacher, at);

  // فاتورة نوفمبر وهي مفتوحة: قيدها في تاريخها.
  const open = (await issueInvoice(ctx(admin, env.DB, jan), invoiceInput(family, sub, '2025-11-20'))).invoice_id;
  await fire('invoice.issued');
  expect((await journal('invoice', open)).posting_date).toBe('2025-11-20');
  expect(await issues()).toEqual([]);

  await changePeriodLock(ctx(owner, env.DB, jan), { period: '2025-11', action: 'close', expected_version: 0, expected_locked: false });

  // دفعة اتسجلت في نوفمبر بعد القفل: الترحيل بيتأجل لأول فترة مفتوحة، وبيسيب سجل تأجيل.
  const payment = ulid();
  await run("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,created_by,updated_at) VALUES(?1,?2,'payment',900,'USD','2025-11-26T10:00:00.000Z',?3,?4,?5,'user:u_admin',?5)", payment, family, 'a'.repeat(64), 'b'.repeat(64), at);
  await run("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,created_by,updated_at) VALUES(?1,?2,?3,'USD',900,'paid',?4,'user:u_admin',?4)", ulid(), payment, open, at);
  await run("UPDATE invoices SET status='paid' WHERE id=?1", open);
  await backfillLedgerSource(ctx(owner, env.DB, jan), { source_type: 'payment', source_id: payment }, { reason: 'دفعة قديمة اتسجلت متأخر', owner: true });
  expect((await journal('payment', payment)).posting_date).toBe('2025-12-01');

  // فاتورة بتاريخ في شهر مقفول: القيد بيتزحزح لأول فترة مفتوحة (زي أودو)، وتاريخ الفاتورة نفسه ما بيتغيّرش.
  const family2 = (await createCard('+12125550188')).family.id, child2 = ulid(), sub2 = ulid();
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake evidence child 2',?3,?3)", child2, family2, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2025-11-01','Africa/Cairo',?5,?5)", sub2, child2, family2, teacher, at);
  const shifted = (await issueInvoice(ctx(admin, env.DB, jan), invoiceInput(family2, sub2, '2025-11-27'))).invoice_id;
  await fire('invoice.issued');
  expect((await journal('invoice', shifted)).posting_date).toBe('2025-12-01');
  expect(await issues()).toEqual([]);

  // فتح نوفمبر تاني: الزحزحة والتأجيل كانوا واقعتين مشروعتين وقتهم، فمفيش تعارض جديد.
  await changePeriodLock(ctx(owner, env.DB, jan), { period: '2025-11', action: 'reopen', expected_version: 1, expected_locked: true, reason: 'مراجعة الفترة' });
  expect(await issues()).toEqual([]);
  // سجل التأجيل نفسه هو الإثبات، ومقروء من الـAPI (كان مفيش مسار قراءة ليه خالص).
  const invoiceDeferral = await readPostingDeferrals(ctx(owner, env.DB, jan), { source_type: 'invoice', source_id: shifted });
  expect(invoiceDeferral.deferral).toMatchObject({ original_date: '2025-11-27', posting_date: '2025-12-01' });
  const paymentDeferral = await readPostingDeferrals(ctx(owner, env.DB, jan), { source_type: 'payment', source_id: payment });
  expect(paymentDeferral.deferral).toMatchObject({ original_date: '2025-11-26', posting_date: '2025-12-01' });
  expect((await stmt('SELECT COUNT(*) AS c FROM payment_posting_deferrals').first<{ c: number }>())!.c).toBe(1);
});
