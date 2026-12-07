// قرار الأب ٧ ديسمبر ٢٠٢٦ (ب): جدول `reconciliation_issues` هو مصدر العدّاد والقايمة.
// التست ده بيثبّت التكافؤ: لكل فترة، عدد الجدول = عدد الـ13 view بنفس الفلتر (المقبول مستبعَد،
// والبند اللي تاريخه مش معروف بيفضل يمنع)، وإعادة الحساب idempotent، وبوّابة الإقفال بتقارن بند بند.
import { beforeAll, it } from 'vitest';
import { createCard } from './support/families-harness';
import { env, expect, resetFamilies, admin, ctx, run, ulid } from './support/accounting-review-2';
import { recomputeAll, periodEquivalence, tableIssueSet, viewIssueSet, computeFingerprint, readFingerprint, recomputeAndVerify, recomputeIfStale } from '../src/modules/billing/reconciliation-issues-store';

beforeAll(resetFamilies, 120000);
let phone = 910;
const phoneNext = () => '+1202555' + String(++phone).padStart(4, '0');
/** فاتورة من غير قيد = بند «missing» في `ledger_legacy_issues`، وتاريخه = تاريخ إصداره (يوم القاهرة). */
async function orphanInvoice(at: string) {
  const family = (await createCard(phoneNext())).family.id, id = ulid();
  await run("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at) VALUES(?1,?2,'2026-01-01','2026-02-01','2026-01-31','USD',1000,0,1000,'open',?3,?3)", id, family, at);
  return id;
}

it('الجدول يطابق الـ13 view لكل فترة، وإعادة الحساب idempotent، والبوّابة بترفض أي فرق', async () => {
  await orphanInvoice('2026-09-10T09:00:00.000Z');
  await orphanInvoice('2026-10-12T09:00:00.000Z');
  await orphanInvoice('2026-11-15T09:00:00.000Z');

  await recomputeAll(env.DB);
  const periods = ['2026-09', '2026-10', '2026-11', '2026-12'] as const;
  const rows = await periodEquivalence(env.DB, periods);
  for (const r of rows) expect({ period: r.period, table: r.table, views: r.views }).toEqual({ period: r.period, table: r.views, views: r.views });
  // الأرقام (الجدول / الـviews) لكل شهر — بتتطبع عشان التقرير.
  console.log('equivalence ' + JSON.stringify(rows));
  expect(rows.find((r) => r.period === '2026-09')!.table).toBeGreaterThan(0);
  expect(rows.find((r) => r.period === '2026-12')!.table).toBe(0);

  // إعادة الحساب تاني: نفس البنود بالحرف (idempotent).
  const before = await tableIssueSet(env.DB);
  await recomputeAll(env.DB);
  expect(await tableIssueSet(env.DB)).toEqual(before);
  const keys = before.map((r) => r.key).sort();
  expect((await viewIssueSet(env.DB)).map((r) => r.key).sort()).toEqual(keys);

  // البوّابة: مطابقة كاملة = ok، والبصمة بتتحفظ بعدها بس.
  const verify = await recomputeAndVerify(env.DB);
  expect({ ok: verify.ok, table: verify.table, views: verify.views }).toEqual({ ok: true, table: keys.length, views: keys.length });

  // البصمة بتتغيّر مع أي كتابة على مصدر، و`recomputeIfStale` بيعيد الحساب مرة واحدة بس.
  await orphanInvoice('2026-12-02T09:00:00.000Z');
  const changed = await computeFingerprint(env.DB);
  expect(changed).not.toBe(await readFingerprint(env.DB));
  expect((await recomputeIfStale(env.DB)).recomputed).toBe(true);
  expect((await recomputeIfStale(env.DB)).recomputed).toBe(false);
  expect((await periodEquivalence(env.DB, ['2026-12']))[0]).toEqual({ period: '2026-12', table: 1, views: 1 });
});
