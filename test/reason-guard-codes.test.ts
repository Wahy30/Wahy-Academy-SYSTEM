// ٩ ديسمبر ٢٠٢٦: أكواد حراس الكتابة (مرحلة ١) — كل كود بيقول إيه اللي اتغيّر، والحارس اللي مالوش كود أخص بيرجع
// `record_changed` بالنص المفهوم من messages.ts، مش نص ثابت مبهم.
import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import { API_ERROR_REASONS, type ApiError } from '../src/contracts/api';
import { REASON_TEXT } from '../src/shared/reason-text';
import { STALE_WRITE_MESSAGE } from '../src/shared/messages';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/reports/module';
import invoiceLifecycleSrc from '../src/modules/billing/invoice-lifecycle.ts?raw';
import paymentReversalsSrc from '../src/modules/billing/payment-reversals.ts?raw';
import creditNotesSrc from '../src/modules/billing/credit-notes.ts?raw';
import creditApplicationsSrc from '../src/modules/billing/credit-applications.ts?raw';

const NEW_CODES = ['invoice_changed', 'payment_changed', 'credit_note_changed', 'subscription_changed', 'teacher_schedule_changed', 'rate_changed', 'price_changed', 'family_changed', 'staff_changed'] as const;
const FAILING = 'SELECT 1 WHERE 0=1';

it('كل كود جديد معرّف وله نص عربي ومش مكرر', () => {
  const texts = NEW_CODES.map((c) => REASON_TEXT[c]);
  for (const c of NEW_CODES) {
    expect(API_ERROR_REASONS).toContain(c);
    expect(REASON_TEXT[c]).toMatch(/[\u0600-\u06FF]/);
  }
  expect(new Set(texts).size).toBe(texts.length);
});

it('الحارس بيرجّع الكود اللي اتمرر له بالظبط', async () => {
  for (const code of NEW_CODES) {
    const tx = new TxImpl({ db: env.DB, module: def, actor: 'user:u_admin' });
    tx.assert(FAILING, [], code);
    tx.audit({ entity: 'reports_daily', entityId: 'x', action: 'test' });
    const err = (await tx.commit().then(() => null, (e) => e)) as ApiError;
    expect(err?.reasonCode, code).toBe(code);
    expect(err?.message, code).toBe(REASON_TEXT[code]);
  }
});

it('الحارس اللي مالوش كود أخص بيرجع record_changed بنص «اتغير من ساعة ما فتحته»', async () => {
  const tx = new TxImpl({ db: env.DB, module: def, actor: 'user:u_admin' });
  tx.assert(FAILING, []);
  tx.audit({ entity: 'reports_daily', entityId: 'x', action: 'test' });
  const err = (await tx.commit().then(() => null, (e) => e)) as ApiError;
  expect(err?.reasonCode).toBe('record_changed');
  expect(err?.message).toBe(STALE_WRITE_MESSAGE);
});

// أربعة أكواد معرّفين لمرحلة ٢ (لسه مفيش حارس في مرحلة ١). الكود المعرّف من غير حارس مسموح:
// مفيش تست بيطلب إن كل كود معرّف يبقى له حارس، عشان ما يبقاش فشل كاذب لما نضيف كود قبل استخدامه.
const DEFINED_NOT_YET_USED = ['teacher_schedule_changed', 'rate_changed', 'price_changed', 'staff_changed'] as const;

it('الكود المعرّف من غير حارس مسموح', () => {
  for (const c of DEFINED_NOT_YET_USED) {
    expect(API_ERROR_REASONS).toContain(c);
    expect(REASON_TEXT[c]).toMatch(/[\u0600-\u06FF]/);
  }
  const used = NEW_CODES.filter((c) => !(DEFINED_NOT_YET_USED as readonly string[]).includes(c));
  expect(used).toEqual(['invoice_changed', 'payment_changed', 'credit_note_changed', 'subscription_changed', 'family_changed']);
});

// قايمة الشروط المركّبة المعتمدة (٧ مواضع): الحراس اللي شرطهم مزيج من أكتر من حالة.
// كل سطر بيثبّت الكود المعتمد لحارسه، فأي كود غلط يتكتب لحارس غلط بيفشّل التست.
const COMPOSITE_SITES: Array<[string, string, string]> = [
  ['invoice-lifecycle.ts:69', invoiceLifecycleSrc, "assert(a.sql,a.args, 'record_changed')"],
  ['invoice-lifecycle.ts:65 g.sql', invoiceLifecycleSrc, "assert(g.sql,g.args, 'invoice_changed')"],
  ['invoice-lifecycle.ts:65 CREDIT_CLEAR', invoiceLifecycleSrc, "assert(CREDIT_CLEAR,[d.invoice_id], 'invoice_changed')"],
  ['invoice-lifecycle.ts:65 invoices status', invoiceLifecycleSrc, "assert('SELECT 1 FROM invoices WHERE id=?1 AND status=?2 AND deleted_at IS NULL',[d.invoice_id,prior.status], 'invoice_changed')"],
  ['payment-reversals.ts:64 q loop', paymentReversalsSrc, "assert(q,[id], 'payment_changed')"],
  ['payment-reversals.ts:68 NO_REFUNDS', paymentReversalsSrc, "assert(NO_REFUNDS,[id], 'payment_changed')"],
  ['payment-reversals.ts:75 MANAGED', paymentReversalsSrc, "assert(MANAGED,[i.id], 'invoice_changed')"],
  ['payment-reversals.ts:75 NO_CORRECTIONS', paymentReversalsSrc, "assert(NO_CORRECTIONS,[i.id], 'invoice_changed')"],
  ['credit-notes.ts:88 q loop', creditNotesSrc, "assert(q,[p.payment_id], 'payment_changed')"],
  ['credit-applications.ts:38 LIVE_FAMILY_SQL', creditApplicationsSrc, "assert(LIVE_FAMILY_SQL,[i.family_id], 'family_changed')"],
  ['credit-applications.ts:38 MANAGED', creditApplicationsSrc, "assert(MANAGED,[id], 'invoice_changed')"],
  ['credit-applications.ts:38 ASSERT_INVOICE', creditApplicationsSrc, "assert(ASSERT_INVOICE,[id,i.family_id,cur,i.total,i.status,i.allocated], 'invoice_changed')"],
];

it('الحراس في المواضع المركّبة شايلين الكود المعتمد لكل واحد', () => {
  for (const [site, src, fragment] of COMPOSITE_SITES) {
    expect(src.includes(fragment), site).toBe(true);
  }
});
