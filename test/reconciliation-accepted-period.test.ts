// قرار الأب ٧ ديسمبر ٢٠٢٦: سجل «بنود مقبولة» اللي بيظهر جوه بانل الشهر لازم يكون **بتاع الشهر ده**.
// العيب على الستيدج: ٧ قبولات (٠٥:٥٢–٠٦:٠١Z) ظهرت تحت كل شهر من ٢٤ شهر، حتى ٢٠٢٥-٠١ اللي مفيهاش حركة.
// الرقم فوق البانل بيقول «٠» والجدول تحته فيه ٧ — وده يخالف قاعدة أحمد: الرقم لازم يطابق تفاصيله.
import { beforeAll, it } from 'vitest';
import { env, expect, resetFamilies, ctx, active, invoice, stmt, run, owner, ulid, close } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
import { readPeriodCloseChecklist } from '../src/modules/billing/ledger-close-checklist';
beforeAll(resetFamilies, 120000);
/** فاتورة مستندها ٢٠٢٦-٠١ (الـhelper بيثبت `jan`) — يوم المستند مقروء من `created_at` اللي الفاتورة اتولدت بيه. */
async function openInvoice() {
  const f = (await createCard('+1202555' + String(7000 + Math.floor(Math.random() * 900)))).family.id;
  return (await invoice(f, 'USD', false, '2026-09-01', '2026-10-01', false)).id;
}
async function accept(acceptanceId: string, id: string, at: string) {
  await run("INSERT INTO ledger_reconciliation_acceptances(id,source_type,source_id,issue,reason,created_by,created_at) VALUES(?1,'invoice',?2,'missing','حالة الفاتورة اتظبطت بعد الإصدار والقيد نفسه صح','user:u_owner',?3)", acceptanceId, id, at);
  // 0193: القبول بقى لكل كود دقيق في جدول الأكواد، والصف القديم مرساة بس. القايمة بتقرا من جدول الأكواد،
  // فالقبول لازم يكتب الصفين — من غير كده القبول مالوش وجود في القايمة (زي أي قبول ما قبل 0193 بعد الـbackfill).
  await run("INSERT INTO ledger_reconciliation_acceptance_codes(acceptance_id,code,created_at,created_by) VALUES(?1,'missing',?2,'user:u_owner')", acceptanceId, at);
}
it('قبول على بند ديسمبر مش بيظهر في سبتمبر، والشهر اللي مفيهوش قبولات بيرجّع قايمة فاضية', async () => {
  await active('invoice', 'payment');
  // الفاتورتين مستندهما ٢٠٢٦-٠١ (وقت إنشائهم) — يعني بندهم في يناير مش في سبتمبر.
  const a = await openInvoice();
  const b = await openInvoice();
  await recomputeAll(env.DB);
  await accept(ulid(), a, '2026-12-07T05:52:00.000Z');
  await accept(ulid(), b, '2026-12-07T05:53:00.000Z');
  await recomputeAll(env.DB);
  const ids = (p: { accepted_issues: { source_id: string }[] }) => p.accepted_issues.map((x) => x.source_id).sort();
  const january = await readPeriodCloseChecklist(ctx(owner), { period: '2026-01', limit: 50, after: null });
  const september = await readPeriodCloseChecklist(ctx(owner), { period: '2026-09', limit: 50, after: null });
  const none = await readPeriodCloseChecklist(ctx(owner), { period: '2025-01', limit: 50, after: null });
  // الشهر بتاع البند بيشوف قبوله، والشهر التاني مش بيشوفه.
  expect(ids(january)).toEqual([a, b].sort());
  expect(ids(september)).toEqual([]);
  // شهر مفيهوش أي حركة: قايمة فاضية — مش سجل عام متكرر تحت كل شهر.
  expect(none.accepted_issues).toEqual([]);
  expect(none.accepted_truncated).toBe(false);
}, 120000);

// قرار الأب ٨ ديسمبر ٢٠٢٦ (١ب): البند اللي بيتكشف **بعد** ما شهره اتقفل لازم يبقى له سطح في أول شهر مفتوح،
// ويفضل ظاهر لحد ما يتحل أو يتقبل بسبب مسجل. السطح قراءة بس — الفيتو نفسه لسه على فترة البند.
it('بند اتكشف بعد الإقفال بيظهر في أول شهر مفتوح وبس', async () => {
  // يناير بيتقفل نضيف بعد ما نقبل بنود الفاتورة الحالية، وبعد الإقفال بيظهر انحراف جديد عليها.
  const id = await openInvoice();
  await recomputeAll(env.DB);
  const open = (await env.DB.prepare("SELECT issue FROM reconciliation_issues WHERE source_id=?1 AND accepted=0").bind(id).all<{ issue: string }>()).results;
  for (const row of open) {
    const acc = ulid();
    await accept(acc, id, '2026-01-20T09:00:00.000Z');
    await run("INSERT OR IGNORE INTO ledger_reconciliation_acceptance_codes(acceptance_id,code,created_at,created_by) VALUES(?1,?2,'2026-01-20T09:00:00.000Z','user:u_owner')", acc, row.issue);
  }
  await recomputeAll(env.DB);
  await close('2026-01');
  // انحراف حقيقي بعد الإقفال على نفس المستند.
  await run("UPDATE invoices SET status='partial' WHERE id=?1", id);
  await recomputeAll(env.DB);
  const feb = await readPeriodCloseChecklist(ctx(owner), { period: '2026-02', limit: 50, after: null });
  expect(feb.post_close_issues.map((x: { source_id: string }) => x.source_id)).toContain(id);
  const march = await readPeriodCloseChecklist(ctx(owner), { period: '2026-03', limit: 50, after: null });
  expect(march.post_close_issues).toEqual([]);
  await run("UPDATE invoices SET status='paid' WHERE id=?1", id);
  await recomputeAll(env.DB);
}, 120000);
