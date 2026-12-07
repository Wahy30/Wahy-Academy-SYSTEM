// قرار الأب ٧ ديسمبر ٢٠٢٦ (ب): جدول `reconciliation_issues` هو مصدر العدّاد والقايمة.
// التست ده بيثبّت التكافؤ: لكل فترة، عدد الجدول = عدد الـ13 view بنفس الفلتر (المقبول مستبعَد،
// والبند اللي تاريخه مش معروف بيفضل يمنع)، وإعادة الحساب idempotent، وبوّابة الإقفال بتقارن بند بند.
import { beforeAll, it } from 'vitest';
import { createCard } from './support/families-harness';
import { env, expect, resetFamilies, admin, owner, ctx, run, ulid } from './support/accounting-review-2';
import { recomputeReconciliation } from '../src/modules/billing/ledger-reconciliation';
import { recomputeAll, periodEquivalence, tableIssueSet, viewIssueSet, computeFingerprint, readFingerprint, recomputeAndVerify, recomputeIfStale, derivedRowCount, saveFingerprint } from '../src/modules/billing/reconciliation-issues-store';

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

// ٧ ديسمبر ٢٠٢٦ — عيب الستيدج: مسح الجدول المشتق من غير أي تغيير في المصدر خلّى العدّاد صفر
// و`can_close` true (شهر ٢٠٢٦-٠٩ و٢٠٢٦-١٠ و٢٠٢٦-١٢ كلهم بقوا صفر مع إن الداتا ما اتغيّرتش).
// السبب: البصمة كانت بتقرا جداول المصدر بس، والجدول المشتق بيتفضّى من الميجريشن (0192/0193).
it('مسح الجدول المشتق من غير تغيير في المصدر بيعيد الحساب ومش بيخلّي العدّاد صفر', async () => {
  await orphanInvoice('2026-09-20T09:00:00.000Z');
  await recomputeAll(env.DB);
  const rows = await derivedRowCount(env.DB);
  expect(rows).toBeGreaterThan(0);
  await saveFingerprint(env.DB, await computeFingerprint(env.DB), new Date(), rows);
  // جدول مطابق + بصمة محفوظة = مفيش إعادة حساب (مفيش شغل زيادة على كل قراءة).
  expect((await recomputeIfStale(env.DB)).recomputed).toBe(false);
  // الميجريشن بيمسح الجدول المشتق بس — المصدر ما اتغيّرش ولا صف.
  await env.DB.prepare('DELETE FROM reconciliation_issues').run();
  expect(await derivedRowCount(env.DB)).toBe(0);
  expect((await recomputeIfStale(env.DB)).recomputed).toBe(true);
  expect(await derivedRowCount(env.DB)).toBe(rows);
  expect((await recomputeIfStale(env.DB)).recomputed).toBe(false);
  // صف بصمة قديم (قبل ما `rows` تتسجّل) بيعيد الحساب مرة واحدة بدل ما يتعامل كأنه محدّث.
  await env.DB.prepare("UPDATE settings SET value_json=json_remove(value_json,'$.rows') WHERE key='ledger.reconciliation_fingerprint'").run();
  expect((await recomputeIfStale(env.DB)).recomputed).toBe(true);
  expect((await recomputeIfStale(env.DB)).recomputed).toBe(false);
});

// قرار الأب ٧ ديسمبر ٢٠٢٦: إعادة الحساب فعل صريح مسجّل — الحساب برّه، والكتابة (البنود + صف التدقيق) في batch واحد،
// وإعادة حساب من غير أثر في السجل أسوأ من إعادة حساب فشلت.
it('إعادة الحساب: صف تدقيق واحد باسم الفاعل في نفس المعاملة، والمحاسب مرفوض', async () => {
  const count = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE entity='reconciliation_issues' AND action='recompute'").first<{ n: number }>())!.n;
  const before = await count();
  const r = await recomputeReconciliation(ctx(owner));
  expect(Number.isSafeInteger(r.before)).toBe(true); expect(Number.isSafeInteger(r.after)).toBe(true);
  expect(Array.isArray(r.added)).toBe(true); expect(Array.isArray(r.removed)).toBe(true); expect(typeof r.at).toBe('string');
  expect(await count()).toBe(before + 1);
  const row = (await env.DB.prepare("SELECT actor,user_id,before_json,after_json,reason FROM audit_log WHERE entity='reconciliation_issues' AND action='recompute' ORDER BY at DESC LIMIT 1").first<{ actor: string; user_id: string; before_json: string; after_json: string; reason: string }>())!;
  const ownerId = (owner as { userId: string }).userId;
  expect(row.actor).toBe('user:' + ownerId); expect(row.user_id).toBe(ownerId);
  expect(JSON.parse(row.before_json)).toHaveProperty('issues'); expect(JSON.parse(row.after_json)).toHaveProperty('added');
  expect(row.reason).toContain('إعادة حساب');
  // المحاسب بيقرا المطابقة وبيسجّل مصروف، بس إعادة الحساب مش من حقه.
  await expect(recomputeReconciliation(ctx({ kind: 'user', userId: 'u_accountant', role: 'accountant' }))).rejects.toMatchObject({ code: 'forbidden' });
  expect(await count()).toBe(before + 1);
}, 120000);
