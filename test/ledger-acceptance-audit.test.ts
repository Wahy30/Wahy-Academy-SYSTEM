// عيب أ (جيميناي 7 ديسمبر 2026): قبول بند المطابقة كان بيتكتب في audit_log ومش ظاهر في سجل المراجعة خالص،
// لأن `readLedgerAudit` بيفلتر على قايمة كيانات مسموحة. وعيب ب: التحقق من السبب كان ٣ حروف بس.
// التست ده بيقفل الاتنين من غير أي بيانات مطابقة وهمية: القاعدة المشتركة (نص) + الكيانات في السجل (صفوف audit_log).
import { env } from 'cloudflare:test';
import { beforeAll, expect, it } from 'vitest';
import { req, resetFamilies } from './support/families-harness';
import { active } from './support/accounting-review-2';
import { ulid } from '../src/shared/ulid';
import { ACCEPTANCE_REASON_MIN, acceptanceReasonProblem } from '../src/shared/reconciliation-codes';

// البوابة بتتحقق من الفاعل والترانزاكشن، فبنقرا من نفس المسار اللي الشاشة بتقرا منه.
beforeAll(async () => { await resetFamilies(); await active('invoice', 'payment'); });

it('سبب القبول: ١٥ حرف على الأقل، حرف عربي واحد، وممنوع كود نظام خام', () => {
  // اللي اتسجل فعلاً على الستيدج ومسموحش يعدّي تاني.
  expect(acceptanceReasonProblem('QA: legacy amount_mismatch reviewed and accepted')).toMatch(/بالعربي/);
  expect(acceptanceReasonProblem('QA test 7 Dec: accept one legacy invoice mismatch')).toMatch(/بالعربي/);
  expect(acceptanceReasonProblem('مراجعة amount_mismatch وقبوله')).toMatch(/كود نظام/);
  expect(acceptanceReasonProblem('قبول')).toMatch(new RegExp(String(ACCEPTANCE_REASON_MIN)));
  // السبب السليم بيعدّي، والمسافات الزيادة بتتشال قبل القياس.
  expect(acceptanceReasonProblem('الفاتورة في شهر مقفول فالقيد اتسجل في أول فترة مفتوحة واتأكد إن المبلغ صح')).toBeNull();
  expect(acceptanceReasonProblem('  الفاتورة في شهر مقفول فالقيد اتسجل في أول فترة مفتوحة  ')).toBeNull();
});

it('سجل المراجعة بيعرض حدث القبول على المستند، وتصحيح السبب على كيان القبول — وصفوف الإنشاء بتفضل مطويّة زي باقي السجل', async () => {
  const acceptanceId = ulid(), invoiceId = ulid(), at = new Date().toISOString();
  const row = (id: string, entity: string, entityId: string, action: string, after: Record<string, unknown>) =>
    env.DB.prepare('INSERT INTO audit_log (id,user_id,actor,entity,entity_id,action,before_json,after_json,request_id,at,reason) VALUES(?1,NULL,?2,?3,?4,?5,NULL,?6,NULL,?7,?8)')
      .bind(id, 'user:u_owner', entity, entityId, action, JSON.stringify(after), at, 'قبول بند مطابقة').run();
  // صفوف الإنشاء على كيان القبول: بتتكتب، ومطويّة من السجل زي أي صف create تاني (الخط الزمني مايتكررش).
  await row(ulid(), 'ledger_reconciliation_acceptances', acceptanceId, 'create', { source_type: 'invoice', source_id: invoiceId, issue: 'posting_date_mismatch', reason: 'الفاتورة في شهر مقفول فالقيد اتسجل في أول فترة مفتوحة' });
  // حدث المستند نفسه — ده اللي بيخلي القبول يبان في السجل وفي شاتر الفاتورة.
  await row(ulid(), 'invoices', invoiceId, 'reconciliation_accept', { issue: 'posting_date_mismatch', reason: 'الفاتورة في شهر مقفول فالقيد اتسجل في أول فترة مفتوحة', month: '2026-11', source_type: 'invoice', source_id: invoiceId, acceptance_id: acceptanceId });
  // تصحيح سبب append-only على نفس القبول — ده اللي محتاج الكيان في القايمة البيضاء.
  await row(ulid(), 'ledger_reconciliation_acceptances', acceptanceId, 'reason_correction', { acceptance_id: acceptanceId, old_reason: 'سبب قديم غلط', new_reason: 'الفاتورة في شهر مقفول فالقيد اتسجل في أول فترة مفتوحة' });
  const r = await req('GET', '/billing/ledger/audit?limit=50', 'owner');
  const cnt = await env.DB.prepare('SELECT count(*) AS n FROM audit_log').first<{ n: number }>();
  const ev = (r.json.events ?? []) as { entity: string; action: string; after: Record<string, unknown> | null }[];
  const doc = ev.find((e) => e.entity === 'invoices' && e.action === 'reconciliation_accept')!;
  expect(doc, 'حدث القبول على المستند لازم يبان في سجل المراجعة').toBeTruthy();
  expect(doc.after).toMatchObject({ month: '2026-11', acceptance_id: acceptanceId });
  const fix = ev.find((e) => e.entity === 'ledger_reconciliation_acceptances' && e.action === 'reason_correction')!;
  expect(fix, 'تصحيح السبب لازم يبان — الكيان بقى مسموح').toBeTruthy();
  expect(fix.after).toMatchObject({ new_reason: 'الفاتورة في شهر مقفول فالقيد اتسجل في أول فترة مفتوحة' });
  expect(ev.some((e) => e.entity === 'ledger_reconciliation_acceptances' && e.action === 'create')).toBe(false);
});
