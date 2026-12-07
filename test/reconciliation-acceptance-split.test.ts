// قرار الأب ٧ ديسمبر ٢٠٢٦: القبول مفتاحه الكود بالحرف. قبول `amount_mismatch` القديم (قبل تقسيمه في 0192)
// مينفعش يتحوّل لكود دقيق محددش حد — ده إخفاء بند مش قبوله. الميجريشن 0196 بتشيل الصفوف اللي الـbackfill
// بتاع 0193 كتبها، والبند يرجع مفتوح. التست ده بيشغّل **نص الحذف الحقيقي** من ملف الميجريشن.
import { beforeAll, it } from 'vitest';
import { env, expect, resetFamilies, ctx, active, invoice, stmt, run, owner, ulid } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
import { ISSUE_CODES } from '../src/modules/billing/ledger-reconciliation';
const sqlText = import.meta.glob('../migrations/0196_*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const migration = Object.values(sqlText)[0]!;
const deleteStmt = migration.match(/DELETE FROM ledger_reconciliation_acceptance_codes[\s\S]*?;/)?.[0];
beforeAll(resetFamilies, 120000);
/** فاتورة بقيد مرحّل تاريخه في شهر تاني = `posting_date_mismatch` حقيقي (مش صف مزروع). */
async function mismatchedInvoice(at: string) {
  const f = (await createCard('+1202555' + String(8000 + Math.floor(Math.random() * 999)))).family.id;
  const id = (await invoice(f, 'USD', false, '2026-09-01', '2026-10-01', true)).id;
  const trig = (await stmt("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='journal_entries'").all<{ name: string }>()).results ?? [];
  for (const t of trig) await run('DROP TRIGGER IF EXISTS ' + t.name);
  await run("UPDATE journal_entries SET posting_date=?2 WHERE source_type='invoice' AND source_id=?1", id, at);
  return id;
}
async function accepted(id: string) {
  const r = await stmt("SELECT accepted FROM reconciliation_issues WHERE source_type='invoice' AND source_id=?1 AND issue='posting_date_mismatch'", id).first<{ accepted: number }>();
  return r?.accepted ?? null;
}
it('قبول بكود قديم مش بيغطي كود جديد، والقبول الحقيقي بيفضل ساري', async () => {
  await active('invoice', 'payment');
  expect(deleteStmt).toBeTruthy();
  // (١) البند موجود ومفتوح.
  const backfilled = await mismatchedInvoice('2026-12-01');
  await recomputeAll(env.DB);
  expect(await accepted(backfilled)).toBe(0);
  // (٢) الـbackfill بتاع 0193: صف قبول قديم `amount_mismatch` (٠٥:٥٢Z) + كود `posting_date_mismatch` بنفس وقته.
  const anchor = ulid();
  await run("INSERT INTO ledger_reconciliation_acceptances(id,source_type,source_id,issue,reason,created_by,created_at) VALUES(?1,'invoice',?2,'amount_mismatch','تسوية موثقة','user:u_owner','2026-12-07T05:52:00.000Z')", anchor, backfilled);
  await run("INSERT INTO ledger_reconciliation_acceptance_codes(acceptance_id,code,created_at,created_by) VALUES(?1,'posting_date_mismatch','2026-12-07T05:52:00.000Z','user:u_owner')", anchor);
  await recomputeAll(env.DB);
  expect(await accepted(backfilled)).toBe(1); // العيب: القبول القديم خبّى البند
  // (٣) الحذف الحقيقي من 0196: البند يرجع مفتوح.
  await run('DROP TRIGGER IF EXISTS ledger_reconciliation_acceptance_codes_no_delete');
  await run(deleteStmt!);
  await recomputeAll(env.DB);
  expect(await accepted(backfilled)).toBe(0);
  // (٤) القبول الحقيقي (بوقته هو، بعد 0193) بيفضل ساري — الحذف مش بيمسح قبول حد.
  const fresh = await mismatchedInvoice('2026-12-02');
  await recomputeAll(env.DB);
  expect(await accepted(fresh)).toBe(0);
  const anchor2 = ulid();
  await run("INSERT INTO ledger_reconciliation_acceptances(id,source_type,source_id,issue,reason,created_by,created_at) VALUES(?1,'invoice',?2,'amount_mismatch','تسوية موثقة','user:u_owner','2026-12-07T12:30:00.000Z')", anchor2, fresh);
  await run("INSERT INTO ledger_reconciliation_acceptance_codes(acceptance_id,code,created_at,created_by) VALUES(?1,'posting_date_mismatch','2026-12-07T12:30:00.000Z','user:u_owner')", anchor2);
  await run(deleteStmt!);
  await recomputeAll(env.DB);
  expect(await accepted(fresh)).toBe(1);
}, 120000);
// قرار الأب ٧ ديسمبر ٢٠٢٦: القبول اليتيم (بند اتصلح في الداتا بعد قبوله) **تحذير** مش أحمر — القبول تاريخ مش خطأ.
// الأحمر المنفصل: أي كود في `acceptance_codes` مش معروف في `ISSUE_CODES` — ده اللي بيخفي بند.
it('كود قبول مش معروف في ISSUE_CODES = أحمر، والقبول اليتيم = تحذير', async () => {
  await recomputeAll(env.DB);
  const orphans = (await stmt(`SELECT c.acceptance_id||'|'||c.code AS k FROM ledger_reconciliation_acceptance_codes c
    JOIN ledger_reconciliation_acceptances a ON a.id=c.acceptance_id
    WHERE NOT EXISTS(SELECT 1 FROM reconciliation_issues i WHERE i.source_type=a.source_type AND i.source_id=a.source_id AND i.issue=c.code)`).all<{ k: string }>()).results ?? [];
  if (orphans.length > 0) console.warn('orphan acceptances (warning, not a failure): ' + JSON.stringify(orphans.map((r) => r.k)));
  // الأحمر: كود قبول مش معروف في قايمة الأكواد — القبول بيفضل يغطي بند الشاشة مش شايفاه.
  const codes = (await stmt('SELECT DISTINCT code FROM ledger_reconciliation_acceptance_codes').all<{ code: string }>()).results ?? [];
  const known = new Set<string>(ISSUE_CODES);
  expect(codes.map((r) => r.code).filter((c) => !known.has(c))).toEqual([]);
}, 60000);
