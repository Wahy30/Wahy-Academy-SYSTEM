// شرائح حالة التسوية (طلب المنسق 4:08 م): العدّاد والقايمة من نفس الاستعلام ونفس الفلتر،
// ومجموع العدّادات = إجمالي القايمة بالظبط. بيانات وهمية.
import { env } from 'cloudflare:test';
import { beforeEach, expect, it } from 'vitest';
import { ulid } from '../src/shared/ulid';
import { createCard, frt, resetFamilies } from './support/families-harness';
import { call } from './support/harness';
import { settlementCaseSql } from '../src/modules/billing/queries';
import { invoiceStateOf } from '../src/modules/billing/invoice-state';
import type { Ctx } from '../src/modules/billing/service';

beforeEach(async () => {
  await env.DB.batch(['payment_allocations', 'invoice_lines', 'payments', 'invoices'].map(t => env.DB.prepare('DELETE FROM ' + t)));
  await resetFamilies();
});

// 1) تعبير SQL (اللي الفلتر والعدّاد بيستخدموه) لازم يفصل نفس الحالة اللي `invoiceStateOf` بتفصلها،
//    على كل تركيبة حدود ممكنة — مش نسخة تانية من الشرط، دي مقارنة ميكانيكية بينهم.
it('تعبير حالة التسوية في SQL و`invoiceStateOf` بيدّوا نفس الحالة على كل الحدود', async () => {
  const rows: { c: number; a: number; t: number; s: string }[] = [];
  for (const t of [1000, 500]) for (const c of [0, 300, 500, 700, 1000, 1200]) for (const a of [0, 300, 500, 700, 1000, 1200]) for (const s of ['open', 'partial', 'paid', 'void']) {
    if (a < c) continue; // المخطط بيمنع إجمالي تخصيص أقل من الكاش
    rows.push({ c, a, t, s });
  }
  // D1 بيحدد عدد المتغيرات في الاستعلام، فبنقسم الشبكة لدُفعات.
  let checked = 0;
  for (let i = 0; i < rows.length; i += 20) {
    const chunk = rows.slice(i, i + 20);
    const values = chunk.map(() => '(?,?,?,?)').join(',');
    const res = await env.DB.prepare(`WITH x(c,a,total,status) AS (VALUES ${values}) SELECT ${settlementCaseSql('x.c', 'x.a', 'x.total', 'x.status')} AS k,x.c,x.a,x.total,x.status FROM x`)
      .bind(...chunk.flatMap(r => [r.c, r.a, r.t, r.s])).all<{ k: string; c: number; a: number; total: number; status: string }>();
    expect(res.results).toHaveLength(chunk.length);
    for (const r of res.results) {
      expect(r.k).toBe(invoiceStateOf({ total: r.total, cash: r.c, allocated: r.a, status: r.status }).settlement ?? 'void');
      checked++;
    }
  }
  expect(checked).toBe(rows.length);
  expect(checked).toBeGreaterThan(100);
});

const at = new Date(Date.now() - 3600000).toISOString();
async function invoice(f: string, total: number, status = 'open') {
  const i = ulid();
  await env.DB.prepare("INSERT INTO invoices(id,family_id,period_start,period_end,due_date,currency,subtotal,discount_total,total,status,created_at,updated_at,family_name_snapshot,family_name_state_snapshot) VALUES(?1,?2,'2026-11-01','2026-12-01','2026-11-05','USD',?3,0,?3,?4,?5,?5,'Fictional Parent','named')").bind(i, f, total, status, at).run();
  return i;
}
// الدفع من المسار الحقيقي (مش إدخال مباشر) عشان قيود التخصيص والتريجرات تتحقق زي الإنتاج.
async function pay(f: string, i: string, n: number) {
  const r = await call(frt, 'POST', '/api/billing/payments', { role: 'admin', body: { family_id: f, amount: n, currency: 'USD', paid_at: at, idempotency_key: crypto.randomUUID(), txn_ref: null, allocations: [{ invoice_id: i, amount: n }] } });
  expect(r.status).toBe(200);
}
const readCtx: Ctx = { db: env.DB, now: new Date(), tx: undefined as never, auth: { principal: { kind: 'user', userId: 'u_admin', role: 'admin' }, permission: 'billing.read', scope: 'all' } as never };
const { list: listBilling } = await import('../src/modules/billing/service');

async function fixture() {
  const f = (await createCard('+12125550301', { parent_name: 'Fictional Parent' })).family.id;
  const unsettled = await invoice(f, 1000);
  const partial = await invoice(f, 1000); await pay(f, partial, 400);
  const full = await invoice(f, 1000); await pay(f, full, 1000);
  const voided = await invoice(f, 1000, 'void');
  return { f, unsettled, partial, full, voided };
}

it('العدّادات والقايمة من نفس الفلتر، ومجموع العدّادات = إجمالي القايمة', async () => {
  const { f, full } = await fixture();
  const all = await listBilling(readCtx, 'invoices', { count: ['1'], family_id: [f] });
  const counts = (all as { settlement_counts?: Record<string, number> }).settlement_counts!;
  expect(counts).toEqual({ unsettled: 1, partially_settled: 1, settled_in_full: 1, void: 1 });
  // الحالة اللي عدّادها صفر مش بتتبعت أصلًا (مفيش عدّاد لحالة صفر).
  expect(counts.settled_by_credit).toBeUndefined();
  const total = (all as { total?: number }).total!;
  expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(total);
  // الشريحة بتفلتر القايمة نفسها على السيرفر، والعدّادات بتفضل على الفلتر الكامل.
  const one = await listBilling(readCtx, 'invoices', { count: ['1'], family_id: [f], settlement: ['settled_in_full'] });
  expect((one.rows as { id: string }[]).map(r => r.id)).toEqual([full]);
  expect((one as { total?: number }).total).toBe(counts.settled_in_full);
  expect((one as { settlement_counts?: Record<string, number> }).settlement_counts).toEqual(counts);
});

it('شريحة مش في القايمة ← 400 بيسمّي المفتاح والسبب', async () => {
  const { f } = await fixture();
  const r = await call(frt, 'GET', '/api/billing/invoices?count=1&family_id=' + f + '&settlement=paid', { role: 'admin' });
  expect(r.status).toBe(400);
  const err = await r.json<{ error: { reason?: string; field?: string } }>();
  expect(err.error).toMatchObject({ reason: 'filter_unsupported', field: 'settlement' });
});

// تابا المنيو في الفواتير (قرار أحمد 7 ديسمبر 2026، 8:28 م): لكل تاب رابطه، والقايمة بتتفلتر على السيرفر
// بفلتر المستند — «الفواتير الصادرة» = كل اللي صادر، «فواتير صادرة غير مسددة» = صادرة وحالتها غير مسددة.
it('تاب «الفواتير الصادرة» وتاب «صادرة غير مسددة» بيفلتروا القايمة فعلاً على السيرفر', async () => {
  const { f, unsettled, partial, full, voided } = await fixture();
  const issued = await listBilling(readCtx, 'invoices', { count: ['1'], family_id: [f], document: ['issued'] });
  expect((issued.rows as { id: string }[]).map(r => r.id).sort()).toEqual([unsettled, partial, full].sort());
  expect((issued as { total?: number }).total).toBe(3);
  const un = await listBilling(readCtx, 'invoices', { count: ['1'], family_id: [f], document: ['issued'], settlement: ['unsettled'] });
  expect((un.rows as { id: string }[]).map(r => r.id)).toEqual([unsettled]);
  expect((un as { total?: number }).total).toBe(1);
  const voids = await listBilling(readCtx, 'invoices', { count: ['1'], family_id: [f], document: ['void'] });
  expect((voids.rows as { id: string }[]).map(r => r.id)).toEqual([voided]);
});

it('فلتر مستند مش في القايمة ← 400 بيسمّي المفتاح', async () => {
  const { f } = await fixture();
  const r = await call(frt, 'GET', '/api/billing/invoices?count=1&family_id=' + f + '&document=all', { role: 'admin' });
  expect(r.status).toBe(400);
  const err = await r.json<{ error: { reason?: string; field?: string } }>();
  expect(err.error).toMatchObject({ reason: 'filter_unsupported', field: 'document' });
});
