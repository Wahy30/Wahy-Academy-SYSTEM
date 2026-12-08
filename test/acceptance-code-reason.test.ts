// 0204 (٨ ديسمبر ٢٠٢٦): سبب القبول بيتخزن لكل (مستند+كود)، والشاشة بتعرض سبب آخر قبول لكل كود.
// العيب اللي على الستيدج: قبول إقفال ديسمبر فضل يعرض نص قبول QA القديم تحت بانل القبول في شاشة التقارير، لأن السبب
// كان بيتكتب على مرساة المستند مرة واحدة بس (ledger-reconciliation.ts `if(!anchorRow)`)، والكود التاني
// كان بيتسجل من غير سبب. التست ده على مستند واحد بكودين حقيقيين من 0192 (تاريخ ترحيل + عدد سطور).
import { beforeAll, it } from 'vitest';
import { env, expect, resetFamilies, ctx, active, invoice, stmt, run, owner, ulid } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
import { readPeriodCloseChecklist } from '../src/modules/billing/ledger-close-checklist';
import { acceptReconciliationIssue } from '../src/modules/billing/ledger-reconciliation';
const REASON_DATE = 'تاريخ الترحيل اتظبط على تاريخ الفاتورة بعد مراجعة القيد';
const REASON_LINES = 'سطر ناقص في القيد اتسجل بعد مراجعة الحساب مع المستند';
const REASON_LEGACY = 'قبول قديم اتسجل قبل تعديل الشاشة وسببه محفوظ في سجل المراجعة';
beforeAll(resetFamilies, 120000);
/** فاتورة بكودين حقيقيين على نفس المستند: تاريخ ترحيل في شهر تاني + سطر ناقص في القيد المرحّل. */
async function twoCodesInvoice() {
  const f = (await createCard('+1202555' + String(9000 + Math.floor(Math.random() * 999)))).family.id;
  const id = (await invoice(f, 'USD', false, '2026-09-01', '2026-10-01', true)).id;
  const trig = (await stmt("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name IN ('journal_entries','journal_lines')").all<{ name: string }>()).results ?? [];
  for (const t of trig) await run('DROP TRIGGER IF EXISTS ' + t.name);
  await run("UPDATE journal_entries SET posting_date='2026-12-01' WHERE source_type='invoice' AND source_id=?1", id);
  await run("DELETE FROM journal_lines WHERE entry_id=(SELECT id FROM journal_entries WHERE source_type='invoice' AND source_id=?1 AND posting_kind='issue' AND status='posted')", id);
  return id;
}
const codesOf = async (id: string) => ((await stmt("SELECT issue FROM reconciliation_issues WHERE source_type='invoice' AND source_id=?1 ORDER BY issue", id).all<{ issue: string }>()).results ?? []).map((r) => r.issue);
const acceptedOf = async (id: string) => {
  const page = await readPeriodCloseChecklist(ctx(owner), { period: '2026-01', limit: 100, after: null });
  return page.accepted_issues.filter((r) => r.source_id === id).map((r) => [r.issue, r.reason]).sort();
};
it('سبب مستقل لكل كود على نفس المستند (والقبولين الحقيقيين)', async () => {
  await active('invoice', 'payment');
  const id = await twoCodesInvoice();
  await recomputeAll(env.DB);
  // الكودين موجودين فعلًا على نفس المستند قبل أي قبول.
  expect(await codesOf(id)).toEqual(['line_amount_mismatch', 'line_count_mismatch', 'posting_date_mismatch']);
  // الكودين المقبولين من نفس عيلة المرساة (`amount_mismatch`) — ده بالحرف الشكل اللي كان بيضيّع السبب.
  await acceptReconciliationIssue(ctx(), { source_type: 'invoice', source_id: id, issue: 'posting_date_mismatch', reason: REASON_DATE });
  await acceptReconciliationIssue(ctx(), { source_type: 'invoice', source_id: id, issue: 'line_amount_mismatch', reason: REASON_LINES });
  // الشاشة: صفين، كل واحد بسبب القبول اللي اتكتب معاه — مش نص واحد مكرر. والبند التالت فضل مفتوح.
  expect(await acceptedOf(id)).toEqual([['line_amount_mismatch', REASON_LINES], ['posting_date_mismatch', REASON_DATE]]);
}, 120000);
it('السبب القديم: من سجل المراجعة، وبعده من المرساة — ومفيش سبب بيضيع', async () => {
  await active('invoice', 'payment');
  const id = await twoCodesInvoice();
  await recomputeAll(env.DB);
  expect(await codesOf(id)).toEqual(['line_amount_mismatch', 'line_count_mismatch', 'posting_date_mismatch']);
  const anchor = ulid(), at = '2026-12-07T05:52:00.000Z';
  // شكل القبول الحقيقي قبل 0204: المرساة شايلة السبب، وصف الكود من غير سبب، وسجل المراجعة شايل السبب.
  await run("INSERT INTO ledger_reconciliation_acceptances(id,source_type,source_id,issue,reason,created_by,created_at) VALUES(?1,'invoice',?2,'amount_mismatch',?3,'user:u_owner',?4)", anchor, id, REASON_LEGACY, at);
  await run("INSERT INTO ledger_reconciliation_acceptance_codes(acceptance_id,code,created_at,created_by) VALUES(?1,'posting_date_mismatch',?2,'user:u_owner')", anchor, at);
  await run("INSERT INTO audit_log(id,user_id,actor,entity,entity_id,action,after_json,at) VALUES(?1,'u_owner','user:u_owner','ledger_reconciliation_acceptance_codes',?2,'create',?3,?4)",
    ulid(), anchor + ':posting_date_mismatch', JSON.stringify({ source_type: 'invoice', source_id: id, issue: 'posting_date_mismatch', reason: REASON_LINES }), at);
  // شكل الـbackfill بتاع 0193: صف كود من غير سبب ولا سجل مراجعة → سبب المرساة.
  await run("INSERT INTO ledger_reconciliation_acceptance_codes(acceptance_id,code,created_at,created_by) VALUES(?1,'line_amount_mismatch',?2,'user:u_owner')", anchor, at);
  expect(await acceptedOf(id)).toEqual([['line_amount_mismatch', REASON_LEGACY], ['posting_date_mismatch', REASON_LINES]]);
}, 120000);
