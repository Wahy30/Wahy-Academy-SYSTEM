// WAHY-QA-009 (٩ ديسمبر ٢٠٢٦): كشف حساب الأسرة كان بيرجّع ٢٠٠ لأي أسرة لحساب دوره مبيعات،
// بينما /billing/invoices و/billing/payments و/billing/payment-requests بيرجّعوا ٤٠٣ لنفس الحساب —
// يعني الحاجز كان في الواجهة بس. الإصلاح: الكشف بيمر على نفس حارس إخوته بالحرف
// (requireScope(ctx.auth,'billing.read') = الصلاحية + نطاق all)، ومفيش صلاحية ولا منطق نطاق جديد.
// الحارس ده بيقفل المبيعات حتى على أسرها هي — نفس سلوك الإخوات، وده اللي التست بيثبته.
import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import type { Role } from '../src/contracts/types';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard, frt, resetFamilies } from './support/families-harness';
import { call } from './support/harness';

const at = '2026-11-15T12:00:00.000Z', now = new Date(at);
const owner: Principal = { kind: 'user', userId: 'u_owner', role: 'owner' }, admin: Principal = { kind: 'user', userId: 'u_admin', role: 'admin' };
const ctx = (p: Principal): Ctx => ({ db: env.DB, now, auth: authorize(p, 'billing.recordPayment')!, tx: new TxImpl({ db: env.DB, module: def, actor: ('user:' + (p as { userId: string }).userId) as never, now: () => now }) });
const run = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).run();
const get = (path: string, role: Role) => call(frt, 'GET', path, { role });
const statement = (familyId: string, role: Role) => get('/api/billing/families/' + familyId + '/statement', role);

let cleaned = false, seq = 0;
async function fixture() {
  if (!cleaned) { await resetFamilies(); cleaned = true; }
  const src = await env.DB.prepare('SELECT active,updated_at FROM financial_source_types WHERE code=?1').bind('invoice').first<{ active: number; updated_at: string }>();
  if (src && src.active === 0) await setFinancialSourceActive(ctx(owner), { source_type: 'invoice', active: true, expected_updated_at: src.updated_at });
  const f = (await createCard('+12025550' + String(170 + seq++), { parent_name: 'Fictional Parent' })).family.id, t = ulid(), c = ulid(), s = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake T','male',600,?2,?2)", t, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)", c, f, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)", s, c, f, t, at);
  const b = { family_id: f, period_start: '2026-01-01', period_end: '2026-02-01', due_date: '2026-11-15', invoice_date: '2026-11-15', currency: 'USD', discount: { mode: 'amount', value: 100 }, lines: [{ subscription_id: s, currency: 'USD', amount: 1000, discount: { mode: 'amount', value: 0 } }] };
  const d = await createInvoiceDraft(ctx(admin), b as never), inv = await confirmInvoiceDraft(ctx(admin), { draft_id: d.draft_id });
  const pid = ulid(), key = crypto.randomUUID().replace(/-/g, '').repeat(2);
  await run("INSERT INTO payments(id,family_id,kind,amount,currency,paid_at,idempotency_key_hash,request_hash,created_at,updated_at,created_by) VALUES(?1,?2,'payment',300,'USD',?3,?4,?4,?3,?3,'user:u_admin')", pid, f, at, key);
  await run("INSERT INTO payment_allocations(id,payment_id,invoice_id,currency,amount,invoice_status_after,created_at,updated_at,created_by) VALUES(?1,?2,?3,'USD',300,'partial',?4,?4,'user:u_admin')", ulid(), pid, inv.invoice_id, at);
  await run("UPDATE invoices SET status='partial' WHERE id=?1", inv.invoice_id);
  return { family_id: f, invoice_id: inv.invoice_id, payment_id: pid };
}
const ROLES: Role[] = ['owner', 'admin', 'accountant', 'sales', 'coordinator', 'marketing', 'teacher'];

it('QA-009: the family statement answers exactly like /invoices, /payments and /payment-requests for every role', async () => {
  const b = await fixture(), path = '/api/billing/families/' + b.family_id + '/statement';
  const matrix: Record<Role, { statement: number; invoices: number; payments: number; requests: number }> = {} as never;
  for (const role of ROLES) {
    matrix[role] = {
      statement: (await statement(b.family_id, role)).status,
      invoices: (await get('/api/billing/invoices', role)).status,
      payments: (await get('/api/billing/payments', role)).status,
      requests: (await get('/api/billing/payment-requests', role)).status,
    };
  }
  // المصفوفة المقيسة: اللي ليه قراءة فلوس بنطاق كامل (مالك/إدارة/محاسب) بيدخل، والباقي ٤٠٣.
  expect(matrix).toEqual({
    owner: { statement: 200, invoices: 200, payments: 200, requests: 200 },
    admin: { statement: 200, invoices: 200, payments: 200, requests: 200 },
    accountant: { statement: 200, invoices: 200, payments: 200, requests: 200 },
    sales: { statement: 403, invoices: 403, payments: 403, requests: 403 },
    coordinator: { statement: 403, invoices: 403, payments: 403, requests: 403 },
    marketing: { statement: 403, invoices: 403, payments: 403, requests: 403 },
    teacher: { statement: 403, invoices: 403, payments: 403, requests: 403 },
  });
  // القاعدة اللي بتقفل الثغرة: الكشف = إخوته، لنفس الدور، مفيش استثناء لدور واحد.
  for (const role of ROLES) expect([role, matrix[role].statement]).toEqual([role, matrix[role].invoices]);
  expect(path).toContain('/statement');
});

it('QA-009: the roles that should see it still get the real statement (the fix did not close legitimate work)', async () => {
  const b = await fixture();
  for (const role of ['owner', 'admin', 'accountant'] as Role[]) {
    const r = await statement(b.family_id, role);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    const j = await r.json<{ family: { id: string }; invoices: { id: string; remaining: number }[]; payments: { id: string }[]; totals: { currency: string; invoiced: number; paid: number; remaining: number }[] }>();
    expect(j.family.id).toBe(b.family_id);
    expect(j.invoices.map((i) => [i.id, i.remaining])).toEqual([[b.invoice_id, 600]]);
    expect(j.payments.map((p) => p.id)).toEqual([b.payment_id]);
    expect(j.totals).toEqual([{ currency: 'USD', invoiced: 900, paid: 300, credited: 0, remaining: 600, refunds: 0, reversals: 0, over_allocated: 0 }]);
  }
});

it('QA-009: sales is refused even on a family inside its own scope — the sibling guard is role+scope, not family scope', async () => {
  const b = await fixture();
  await run("UPDATE families SET assignee_id='u_sales' WHERE id=?1", b.family_id);
  // الأسرة بقت في نطاق المبيعات (assignee = u_sales) وبرضه الكشف ٤٠٣ — زي قايمة الفواتير بالحرف.
  expect((await statement(b.family_id, 'sales')).status).toBe(403);
  expect((await get('/api/billing/invoices?family_id=' + b.family_id, 'sales')).status).toBe(403);
  expect((await get('/api/billing/payments?family_id=' + b.family_id, 'sales')).status).toBe(403);
  // ونفس الأسرة للمالك ٢٠٠: الرفض على الدور مش على الأسرة.
  expect((await statement(b.family_id, 'owner')).status).toBe(200);
});

it('QA-009: a service token without billing.read is refused too', async () => {
  const b = await fixture();
  expect((await call(frt, 'GET', '/api/billing/families/' + b.family_id + '/statement', { token: 'families.read' })).status).toBe(403);
  expect((await call(frt, 'GET', '/api/billing/families/' + b.family_id + '/statement', {})).status).toBe(401);
});
