// قرار الأب ٧ ديسمبر ٢٠٢٦: سجل «بنود مقبولة» اللي بيظهر جوه بانل الشهر لازم يكون **بتاع الشهر ده**.
// العيب على الستيدج: ٧ قبولات (٠٥:٥٢–٠٦:٠١Z) ظهرت تحت كل شهر من ٢٤ شهر، حتى ٢٠٢٥-٠١ اللي مفيهاش حركة.
// الرقم فوق البانل بيقول «٠» والجدول تحته فيه ٧ — وده يخالف قاعدة أحمد: الرقم لازم يطابق تفاصيله.
import { beforeAll, it } from 'vitest';
import { env, expect, resetFamilies, ctx, active, invoice, stmt, run, owner, ulid } from './support/accounting-review-2';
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
  // من 0193 القايمة بتقرا الكود الدقيق من ledger_reconciliation_acceptance_codes، فالقبول لازم يكتب صفه.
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
