// قرار الأب ٧ ديسمبر ٢٠٢٦: القبول مفتاحه الكود بالحرف. قبول `amount_mismatch` القديم (قبل تقسيمه في 0192)
// مينفعش يتحوّل لكود دقيق محددش حد — ده إخفاء بند مش قبوله. الميجريشن 0196 بتشيل الصفوف اللي الـbackfill
// بتاع 0193 كتبها، والبند يرجع مفتوح. التست ده بيشغّل **نص الحذف الحقيقي** من ملف الميجريشن.
import { beforeAll, it } from 'vitest';
import { env, expect, resetFamilies, ctx, active, invoice, stmt, run, owner, ulid } from './support/accounting-review-2';
import { createCard } from './support/families-harness';
import { recomputeAll } from '../src/modules/billing/reconciliation-issues-store';
import { readPeriodCloseChecklist } from '../src/modules/billing/ledger-close-checklist';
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
// قرار الأب ٧ ديسمبر ٢٠٢٦ (مراجعة مستقلة): الحذف في 0196 لازم يكون نطاقه **مكتوب زي ما هو** ومُختبر
// على شكل الإنتاج — قبول قديم (صفوفه شكل الـbackfill)، وقبول حقيقي بعد النشر، وقبول كود غير عائلي.
// الفارق الوحيد بين الأول والتاني هو الوقت، فالتست بيثبت الاتنين.
it('نطاق حذف 0196: القديم بيتشال، الجديد بيفضل، وغير العائلي مش بيتلمس', async () => {
  await active('invoice', 'payment');
  // نضافة كاملة: التست اللي قبله بيسيب صفوف قبول، والنطاق بيتقاس على مجموعة معروفة.
  await run('DROP TRIGGER IF EXISTS ledger_reconciliation_acceptance_codes_no_delete');
  await run('DELETE FROM ledger_reconciliation_acceptance_codes');
  const backfilled = await mismatchedInvoice('2026-12-01');
  const fresh = await mismatchedInvoice('2026-12-02');
  const plain = await mismatchedInvoice('2026-12-03');
  await recomputeAll(env.DB);
  // (أ) قبول قديم: الصف الأصلي ٢٠٢٦-١٢-٠١، والكود الدقيق بنفس وقته (شكل الـbackfill).
  const a1 = ulid();
  await run("INSERT INTO ledger_reconciliation_acceptances(id,source_type,source_id,issue,reason,created_by,created_at) VALUES(?1,'invoice',?2,'amount_mismatch','تسوية موثقة','user:u_owner','2026-12-01T09:00:00.000Z')", a1, backfilled);
  await run("INSERT INTO ledger_reconciliation_acceptance_codes(acceptance_id,code,created_at,created_by) VALUES(?1,'posting_date_mismatch','2026-12-01T09:00:00.000Z','user:u_owner')", a1);
  // (ب) قبول حقيقي بعد النشر: وقته هو.
  const a2 = ulid();
  await run("INSERT INTO ledger_reconciliation_acceptances(id,source_type,source_id,issue,reason,created_by,created_at) VALUES(?1,'invoice',?2,'amount_mismatch','تسوية موثقة','user:u_owner','2026-12-07T12:30:00.000Z')", a2, fresh);
  await run("INSERT INTO ledger_reconciliation_acceptance_codes(acceptance_id,code,created_at,created_by) VALUES(?1,'posting_date_mismatch','2026-12-07T12:30:00.000Z','user:u_owner')", a2);
  // (ج) كود غير عائلي قديم: برضه قبل الحد، بس مش من الستة — مش بيتلمس.
  const a3 = ulid();
  await run("INSERT INTO ledger_reconciliation_acceptances(id,source_type,source_id,issue,reason,created_by,created_at) VALUES(?1,'invoice',?2,'invalid_source','تسوية موثقة','user:u_owner','2026-12-01T09:05:00.000Z')", a3, plain);
  await run("INSERT INTO ledger_reconciliation_acceptance_codes(acceptance_id,code,created_at,created_by) VALUES(?1,'invalid_source','2026-12-01T09:05:00.000Z','user:u_owner')", a3);
  const codes = async () => ((await stmt('SELECT acceptance_id||\':\'||code AS k FROM ledger_reconciliation_acceptance_codes ORDER BY 1').all<{ k: string }>()).results ?? []).map((r) => r.k);
  expect(await codes()).toEqual([a1 + ':posting_date_mismatch', a2 + ':posting_date_mismatch', a3 + ':invalid_source'].sort());
  await run(deleteStmt!);
  // القديم العائلي بس هو اللي اتشال. الجديد بيفضل، وغير العائلي بيفضل.
  expect(await codes()).toEqual([a2 + ':posting_date_mismatch', a3 + ':invalid_source'].sort());
  // والبنود: القديم رجع مفتوح، والجديد لسه مقبول.
  await recomputeAll(env.DB);
  expect(await accepted(backfilled)).toBe(0);
  expect(await accepted(fresh)).toBe(1);
}, 120000);

// قرار الأب ٧ ديسمبر ٢٠٢٦: القبول اليتيم لازم يبقى له **سطح** — عدّاد في الـchecklist اللي المالك بيقراه،
// مش تحذير في اللوج محدش بيشوفه. العدّاد على مستوى المستند (صف القبول بيحمل كود العيلة).
it('قبول لمستند مالوش بند مطابقة بيظهر في عدّاد الـchecklist', async () => {
  await active('invoice', 'payment');
  const f = (await createCard('+12025558888')).family.id;
  const clean = (await invoice(f, 'USD', false, '2026-09-01', '2026-10-01', true)).id;
  await recomputeAll(env.DB);
  const before = await readPeriodCloseChecklist(ctx(owner), { period: '2026-01', limit: 50, after: null });
  const a = ulid();
  await run("INSERT INTO ledger_reconciliation_acceptances(id,source_type,source_id,issue,reason,created_by,created_at) VALUES(?1,'invoice',?2,'invalid_source','تسوية موثقة','user:u_owner','2026-12-07T09:00:00.000Z')", a, clean);
  await run("INSERT INTO ledger_reconciliation_acceptance_codes(acceptance_id,code,created_at,created_by) VALUES(?1,'invalid_source','2026-12-07T09:00:00.000Z','user:u_owner')", a);
  await recomputeAll(env.DB);
  const after = await readPeriodCloseChecklist(ctx(owner), { period: '2026-01', limit: 50, after: null });
  expect(after.orphan_acceptances).toBe(before.orphan_acceptances + 1);
  // عمود «مين وامتى»: معرّف داخلي ممنوع يوصل للمستخدم. `created_by` في جدول القبول مقصور على `user:?*`
  // بـCHECK، فالكاتب دايمًا مستخدم — و`actor_name` بيترجمه لاسم من `users` أو «مستخدم» لو الصف مش موجود.
  const ULID = /[0-9A-HJKMNP-TV-Z]{26}/;
  expect(after.accepted_issues.length).toBeGreaterThan(0);
  for (const r of after.accepted_issues) {
    expect(r.actor_name).toBeTruthy();
    expect(r.actor_name).not.toMatch(ULID);
    // الاسم الحقيقي مش المعرّف: العمود بيترجم `user:<id>` لاسم من `users`، مش بيعرض `created_by` الخام.
    expect(r.actor_name).not.toBe(r.created_by);
    expect(r.actor_name).not.toContain('user:');
  }
}, 120000);
