// قرار 7 ديسمبر 2026 (مراجعة أودو 19): إثبات الزحزحة والتأجيل هو **سجل التأجيل نفسه**، مش حالة القفل الحالية.
// المستند اللي اتزحزح أو اتأجل بشكل مشروع وقت القفل مينفعش يبقى تعارض لما الشهر يتفتح تاني — نفس المستند، من غير ما حد يلمسه.
// الشرط الأساسي اللي بيمنع الغلط: المبلغ والعملة والطرف والحساب. التاريخ مينفعش يبقى هو اللي يعمل تعارض.
import { expect, it } from 'vitest';
import { active, admin, ctx, env, issues, jan, journal, owner, run, stmt, ulid } from './support/accounting-review-2';
import { createCard, resetFamilies } from './support/families-harness';
import { issueInvoice } from '../src/modules/billing/invoice-issuance';
import { backfillLedgerSource, readPostingDeferrals } from '../src/modules/billing/ledger-reconciliation';
import { changePeriodLock } from '../src/modules/billing/ledger-periods';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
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
  // 8 ديسمبر 2026: الإقفال وإعادة الفتح مش بيحصلوا في نفس المللي ثانية. شرط صلاحية التأجيل
  // (migrations/0191) بيرتّب ORDER BY created_at DESC, version DESC، فبساعة متجمدة الإجراءين ليهم
  // نفس created_at والـreopen بيكسب بالـversion، فيبقى التأجيل «مش آخر إجراء» ويطلع بندين وهميين.
  const later = new Date(jan.getTime() + 2 * 60 * 1000);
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
  await changePeriodLock(ctx(owner, env.DB, later), { period: '2025-11', action: 'reopen', expected_version: 1, expected_locked: true, reason: 'مراجعة الفترة' });
  expect(await issues()).toEqual([]);
  // سجل التأجيل نفسه هو الإثبات، ومقروء من الـAPI (كان مفيش مسار قراءة ليه خالص).
  const invoiceDeferral = await readPostingDeferrals(ctx(owner, env.DB, jan), { source_type: 'invoice', source_id: shifted });
  expect(invoiceDeferral.deferral).toMatchObject({ original_date: '2025-11-27', posting_date: '2025-12-01' });
  const paymentDeferral = await readPostingDeferrals(ctx(owner, env.DB, jan), { source_type: 'payment', source_id: payment });
  expect(paymentDeferral.deferral).toMatchObject({ original_date: '2025-11-26', posting_date: '2025-12-01' });
  expect((await stmt('SELECT COUNT(*) AS c FROM payment_posting_deferrals').first<{ c: number }>())!.c).toBe(1);
});

// ── حراس سجل التأجيل نفسه (قرار 7 ديسمبر 2026 + المراجعة العدائية): السجل بقى هو اللي بيمنع «التعارض»،
// فلازم يبقى مستحيل يتكتب من غير واقعة قفل حقيقية، ومستحيل يتعدل أو يتشال، والفرق الحقيقي يفضل بيتلقط.
async function familyWithSub(phone: string, start = '2025-10-01') {
  const at = jan.toISOString(), family = (await createCard(phone)).family.id, child = ulid(), sub = ulid(), teacher = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake guard teacher','male',600,?2,?2)", teacher, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake guard child',?3,?3)", child, family, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD',?5,'Africa/Cairo',?6,?6)", sub, child, family, teacher, start, at);
  return { family, sub };
}
// قيد «مزوّر» بنفس شكل قيد الفاتورة (draft ← سطور ← posted) عشان الحراس تتقاس على بيانات حقيقية الشكل.
async function cloneJournal(sourceEntry: string, invoiceId: string, postingDate: string, shrink?: number) {
  const id = ulid(), at = jan.toISOString(), actor = 'user:u_admin';
  await run("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status,created_at,created_by,updated_at) VALUES(?1,'invoice',?2,'issue',?3,'USD',NULL,'draft',?4,?5,?4)", id, invoiceId, postingDate, at, actor);
  const lines = (await stmt('SELECT account_id,category_version_id,currency,debit,credit FROM journal_lines WHERE entry_id=?1 ORDER BY id', sourceEntry).all()).results as { account_id: string; category_version_id: string | null; currency: string; debit: number; credit: number }[];
  // الفرق الحقيقي في المبلغ: بنقلّل أكبر طرف مدين وأكبر طرف دائن بنفس القيمة، فالقيد يفضل متوازن
  // ومقبول في الدفاتر، لكنه مش مطابق لسطور الفاتورة المتوقعة.
  const bigDebit = lines.reduce((a, l) => (l.debit > a.debit ? l : a), lines[0]);
  const bigCredit = lines.reduce((a, l) => (l.credit > a.credit ? l : a), lines[0]);
  for (const l of lines) {
    const debit = shrink && l === bigDebit ? l.debit - shrink : l.debit;
    const credit = shrink && l === bigCredit ? l.credit - shrink : l.credit;
    await run('INSERT INTO journal_lines(id,entry_id,currency,account_id,category_version_id,debit,credit,reverses_line_id,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,NULL,?8,?9)', ulid(), id, l.currency, l.account_id, l.category_version_id, debit, credit, at, actor);
  }
  await run("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1 AND status='draft'", id, at);
  return id;
}
// قيد عكس منشور (زي ما التطبيق بيعملها عند إلغاء فاتورة): سطور معكوسة ومربوطة بالأصل.
async function reverseJournal(entryId: string, postingDate: string) {
  await active('journal_reversal');
  const at = jan.toISOString(), actor = 'user:u_admin', id = ulid();
  await run("INSERT INTO journal_entries(id,source_type,source_id,posting_kind,posting_date,currency,reversal_of,status,created_at,created_by,updated_at) VALUES(?1,'journal_reversal',?2,'reverse',?3,'USD',?2,'draft',?4,?5,?4)", id, entryId, postingDate, at, actor);
  const lines = (await stmt('SELECT id,account_id,category_version_id,currency,debit,credit FROM journal_lines WHERE entry_id=?1 ORDER BY id', entryId).all()).results as { id: string; account_id: string; category_version_id: string | null; currency: string; debit: number; credit: number }[];
  for (const l of lines) await run('INSERT INTO journal_lines(id,entry_id,currency,account_id,category_version_id,debit,credit,reverses_line_id,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)', ulid(), id, l.currency, l.account_id, l.category_version_id, l.credit, l.debit, l.id, at, actor);
  await run("UPDATE journal_entries SET status='posted',posted_at=?2,updated_at=?2 WHERE id=?1 AND status='draft'", id, at);
  return id;
}
async function invoiceWithoutJournal(family: string, sub: string, invoiceDate: string) {
  const source = await stmt("SELECT active,updated_at FROM financial_source_types WHERE code='invoice'").first<{ active: number; updated_at: string }>();
  await setFinancialSourceActive(ctx(owner, env.DB, jan), { source_type: 'invoice', active: false, expected_updated_at: source!.updated_at });
  const id = (await issueInvoice(ctx(admin, env.DB, jan), invoiceInput(family, sub, invoiceDate))).invoice_id;
  const after = await stmt("SELECT active,updated_at FROM financial_source_types WHERE code='invoice'").first<{ active: number; updated_at: string }>();
  await setFinancialSourceActive(ctx(owner, env.DB, jan), { source_type: 'invoice', active: true, expected_updated_at: after!.updated_at });
  return id;
}
const lastAction = async (period: string) => (await stmt('SELECT id,action FROM period_lock_actions WHERE period=?1 ORDER BY version DESC LIMIT 1', period).first<{ id: string; action: string }>())!;
const deferralInsert = (invoiceId: string, journalId: string, original: string, posting: string, action: string | null, actor: string) =>
  run("INSERT INTO invoice_posting_deferrals(id,invoice_id,journal_id,original_date,posting_date,reason_code,period_lock_action_id,created_at,created_by,backfill) VALUES(?1,?2,?3,?4,?5,'closed_period_invoice_shift',?6,?7,?8,0)", ulid(), invoiceId, journalId, original, posting, action, jan.toISOString(), actor);

it('سجل التأجيل: مفيش كتابة من غير أثر قفل، ومفيش تعديل ولا حذف، والفرق الحقيقي لسه بيتلقط', async () => {
  await resetFamilies();
  await active('invoice', 'payment');
  const plainFam = await familyWithSub('+12125550201');
  const plain = (await issueInvoice(ctx(admin, env.DB, jan), invoiceInput(plainFam.family, plainFam.sub, '2025-10-15'))).invoice_id;
  await fire('invoice.issued');
  const plainJournal = await journal('invoice', plain);
  expect(plainJournal.posting_date).toBe('2025-10-15');

  // شهر أكتوبر يتقفل بدري (والدفاتر سليمة) عشان الواقعة تبقى حقيقية زي الإنتاج.
  expect(await issues()).toEqual([]);
  await changePeriodLock(ctx(owner, env.DB, jan), { period: '2025-10', action: 'close', expected_version: 0, expected_locked: false });
  const octClose = await lastAction('2025-10');
  expect(octClose.action).toBe('close');

  // (أ) سجل تأجيل من غير أي أثر قفل حقيقي في الفترة بين التاريخين ← مرفوض.
  const noLockFam = await familyWithSub('+12125550202');
  const noLockInvoice = await invoiceWithoutJournal(noLockFam.family, noLockFam.sub, '2025-10-16');
  const noLockJournal = await cloneJournal(plainJournal.id, noLockInvoice, '2025-11-01');
  await expect(deferralInsert(noLockInvoice, noLockJournal, '2025-10-16', '2025-11-01', null, 'user:u_admin')).rejects.toThrow(/billing_invoice_deferral_conflict/);

  // (ج) تاريخين مش مطابقين للفاتورة أو للقيد ← مرفوض (حتى لو فيه أثر قفل).
  await expect(deferralInsert(noLockInvoice, noLockJournal, '2025-10-20', '2025-11-01', octClose.id, 'user:u_admin')).rejects.toThrow(/billing_invoice_deferral_conflict/);

  // (د) قيد سطوره مش مطابقة: الفرق الحقيقي بيتلقط، والسجل مينفعش يتكتب عليه.
  const mismatchFam = await familyWithSub('+12125550203');
  const mismatchInvoice = await invoiceWithoutJournal(mismatchFam.family, mismatchFam.sub, '2025-10-17');
  const wrong = await cloneJournal(plainJournal.id, mismatchInvoice, '2025-11-01', 100);
  // عقد ٧ ديسمبر ٢٠٢٦ (0192): القيد سطوره مختلفة عن المستند ← line_amount_mismatch (كان amount_mismatch العام).
  // وصف البند بقى شايل document_ref + document_day + journal_posting_date للعرض، فالمقارنة على حقول الهوية.
  expect(await issues()).toContainEqual(expect.objectContaining({ source_type: 'invoice', source_id: mismatchInvoice, issue: 'line_amount_mismatch' }));
  await expect(deferralInsert(mismatchInvoice, wrong, '2025-10-17', '2025-11-01', octClose.id, 'user:u_admin')).rejects.toThrow(/billing_invoice_deferral_conflict/);

  // (ب) السجل القائم (من الزحزحة المشروعة) مستحيل يتعدل أو يتشال ولا يتكرر.
  const shiftedFam = await familyWithSub('+12125550204');
  const shiftedInvoice = (await issueInvoice(ctx(admin, env.DB, jan), invoiceInput(shiftedFam.family, shiftedFam.sub, '2025-10-20'))).invoice_id;
  await fire('invoice.issued');
  expect((await journal('invoice', shiftedInvoice)).posting_date).toBe('2025-11-01');
  const deferral = await stmt('SELECT id,backfill,created_by,period_lock_action_id FROM invoice_posting_deferrals WHERE invoice_id=?1', shiftedInvoice).first<{ id: string; backfill: number; created_by: string; period_lock_action_id: string }>();
  expect(deferral).toMatchObject({ backfill: 0, created_by: 'user:u_admin', period_lock_action_id: octClose.id });
  await expect(run("UPDATE invoice_posting_deferrals SET posting_date='2025-12-01' WHERE id=?1", deferral!.id)).rejects.toThrow(/billing_invoice_deferral_immutable/);
  await expect(run('DELETE FROM invoice_posting_deferrals WHERE id=?1', deferral!.id)).rejects.toThrow(/billing_invoice_deferral_immutable/);
  await expect(deferralInsert(shiftedInvoice, (await journal('invoice', shiftedInvoice)).id, '2025-10-20', '2025-11-01', octClose.id, 'user:u_admin')).rejects.toThrow(/billing_invoice_deferral_conflict/);
  // ومقروء من الـAPI بالعلامة بتاعته (باك-فيل ولا وقت الترحيل).
  const read = await readPostingDeferrals(ctx(owner, env.DB, jan), { source_type: 'invoice', source_id: shiftedInvoice });
  expect(read.deferral).toMatchObject({ backfill: 0, original_date: '2025-10-20', posting_date: '2025-11-01' });
  const list = await issues();
  expect(list).toContainEqual(expect.objectContaining({ source_type: 'invoice', source_id: mismatchInvoice, issue: 'line_amount_mismatch' }));
  expect(list.filter((i) => i.source_id === shiftedInvoice)).toEqual([]);
});

it('سجل التأجيل بيرفض: فاعل مش بشري، مستخدم غير إداري، وقيد عليه عكس — والشهر اللي اتفتح تاني مبقاش أثر قفل', async () => {
  await resetFamilies();
  await active('invoice', 'payment');
  const plainFam = await familyWithSub('+12125550211');
  const plain = (await issueInvoice(ctx(admin, env.DB, jan), invoiceInput(plainFam.family, plainFam.sub, '2025-10-15'))).invoice_id;
  await fire('invoice.issued');
  const plainJournal = await journal('invoice', plain);

  expect(await issues()).toEqual([]);
  await changePeriodLock(ctx(owner, env.DB, jan), { period: '2025-10', action: 'close', expected_version: 0, expected_locked: false });
  const firstClose = await lastAction('2025-10');
  const fam = await familyWithSub('+12125550212');
  const shifted = await invoiceWithoutJournal(fam.family, fam.sub, '2025-10-16');
  const journalId = await cloneJournal(plainJournal.id, shifted, '2025-11-01');

  // (١) الفاعل مطلوب بشري owner/admin: الترحيل التلقائي مش فاعل، ومستخدم غير إداري مرفوض كمان.
  await expect(deferralInsert(shifted, journalId, '2025-10-16', '2025-11-01', firstClose.id, 'handler:invoice.issued')).rejects.toThrow(/billing_invoice_deferral_conflict/);
  await expect(deferralInsert(shifted, journalId, '2025-10-16', '2025-11-01', firstClose.id, 'user:u_sales')).rejects.toThrow(/billing_invoice_deferral_conflict/);

  // (٢) قيد عليه قيد عكس منشور مش دليل على ترحيل قائم.
  await reverseJournal(journalId, '2025-11-01');
  await expect(deferralInsert(shifted, journalId, '2025-10-16', '2025-11-01', firstClose.id, 'user:u_admin')).rejects.toThrow(/billing_invoice_deferral_conflict/);

  // (٣) الاختراق الأخطر: الشهر اتقفل وبعدين اتفتح. صف القفل القديم لسه موجود، لكن آخر إجراء = reopen
  //     → مفيش زحزحة مشروعة، والإقفال القديم مش أثر قفل مقبول (ولا حتى الـreopen نفسه).
  await changePeriodLock(ctx(owner, env.DB, jan), { period: '2025-10', action: 'reopen', expected_version: 1, expected_locked: true, reason: 'مراجعة الفترة' });
  const reopenAction = await lastAction('2025-10');
  expect(reopenAction.action).toBe('reopen');
  const fam2 = await familyWithSub('+12125550213');
  const openShifted = await invoiceWithoutJournal(fam2.family, fam2.sub, '2025-10-18');
  const openJournal = await cloneJournal(plainJournal.id, openShifted, '2025-11-01');
  await expect(deferralInsert(openShifted, openJournal, '2025-10-18', '2025-11-01', firstClose.id, 'user:u_admin')).rejects.toThrow(/billing_invoice_deferral_conflict/);
  await expect(deferralInsert(openShifted, openJournal, '2025-10-18', '2025-11-01', reopenAction.id, 'user:u_admin')).rejects.toThrow(/billing_invoice_deferral_conflict/);
  expect(await stmt('SELECT COUNT(*) AS c FROM invoice_posting_deferrals').first<{ c: number }>()).toEqual({ c: 0 });
});
