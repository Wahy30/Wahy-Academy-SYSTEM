// QA 5 ديسمبر: إصدار مسودات اترجعت لمسودة كان بيفشل بتعارض سجل — تكرار الدورة كذا مرة.
import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft, returnInvoiceToDraft } from '../src/modules/billing/invoice-lifecycle';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard, resetFamilies } from './support/families-harness';

const at = '2026-01-15T12:00:00.000Z', now = new Date(at);
const admin: Principal = { kind: 'user', userId: 'u_admin', role: 'admin' }, owner: Principal = { kind: 'user', userId: 'u_owner', role: 'owner' };
const ctx = (p: Principal = admin): Ctx => ({ db: env.DB, now, auth: authorize(p, 'billing.recordPayment')!, tx: new TxImpl({ db: env.DB, module: def, actor: ('user:' + (p as { userId: string }).userId) as never, now: () => now }) });
const run = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).run();
const one = <T>(sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).first<T>();
const correction = (draft_id: string) => ({ draft_id, reason_code: 'correction' });

it('return-to-draft and reissue survives three cycles', async () => {
  await resetFamilies();
  for (const code of ['invoice', 'journal_reversal']) {
    const s = await one<{ active: number; updated_at: string }>('SELECT active,updated_at FROM financial_source_types WHERE code=?1', code);
    if (s && s.active === 0) await setFinancialSourceActive(ctx(owner), { source_type: code, active: true, expected_updated_at: s.updated_at });
  }
  const f = (await createCard('+12135550999')).family.id, t = ulid(), c = ulid(), s = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake T','male',600,?2,?2)", t, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)", c, f, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',1000,'USD','2026-01-01','Africa/Cairo',?5,?5)", s, c, f, t, at);
  const b = { family_id: f, period_start: '2026-01-01', period_end: '2026-02-01', due_date: '2026-01-05', currency: 'USD', discount: { mode: 'amount', value: 100 }, lines: [{ subscription_id: s, currency: 'USD', amount: 1000, discount: { mode: 'amount', value: 0 } }] };
  let d = await createInvoiceDraft(ctx(), b as never);
  let inv = await confirmInvoiceDraft(ctx(), { draft_id: d.draft_id });
  for (let cycle = 0; cycle < 3; cycle += 1) {
    const ret = await returnInvoiceToDraft(ctx(), correction(d.draft_id));
    expect(ret.draft_id, 'cycle ' + cycle).toBeTruthy();
    const next = await confirmInvoiceDraft(ctx(), { draft_id: ret.draft_id! });
    expect(next.invoice_id).not.toBe(inv.invoice_id);
    inv = next; d = { draft_id: ret.draft_id! };
  }
});
