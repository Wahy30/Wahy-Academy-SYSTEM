// الافتتاحي لكل فاتورة قبل 2026-12-01 (قرار أحمد 5 ديسمبر): المتبقي في تاريخ الانتقال، مدين 1040 / دائن 3010، ومنع تكرار في الداتابيز.
import { env } from 'cloudflare:test';
import { expect, it } from 'vitest';
import type { Principal } from '../src/contracts/api';
import { authorize } from '../src/worker/rbac';
import { TxImpl } from '../src/worker/tx';
import { def } from '../src/modules/billing/module';
import type { Ctx } from '../src/modules/billing/service';
import { createInvoiceDraft } from '../src/modules/billing/invoice-drafts';
import { confirmInvoiceDraft } from '../src/modules/billing/invoice-lifecycle';
import { postInvoiceOpeningBalance } from '../src/modules/billing/invoice-opening';
import { setFinancialSourceActive } from '../src/modules/billing/ledger-catalog';
import { ulid } from '../src/shared/ulid';
import { createCard, resetFamilies } from './support/families-harness';

const at = '2026-11-15T12:00:00.000Z', now = new Date(at);
const admin: Principal = { kind: 'user', userId: 'u_admin', role: 'admin' };
const owner: Principal = { kind: 'user', userId: 'u_owner', role: 'owner' };
const ctxAt = (p: Principal, when: Date): Ctx => ({ db: env.DB, now: when, auth: authorize(p, 'billing.recordPayment')!, tx: new TxImpl({ db: env.DB, module: def, actor: ('user:' + (p as { userId: string }).userId) as never, now: () => when }) });
const ctx = (p: Principal = admin): Ctx => ctxAt(p, now);
const run = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).run();
let cleaned = false, seq = 0;

async function fixture(postedAt: string) {
  if (!cleaned) { await resetFamilies(); cleaned = true; }
  const src = await env.DB.prepare('SELECT active,updated_at FROM financial_source_types WHERE code=?1').bind('invoice').first<{ active: number; updated_at: string }>();
  if (src && src.active === 0) await setFinancialSourceActive(ctx(owner), { source_type: 'invoice', active: true, expected_updated_at: src.updated_at });
  const ob = await env.DB.prepare('SELECT active,updated_at FROM financial_source_types WHERE code=?1').bind('opening_balance').first<{ active: number; updated_at: string }>();
  if (ob && ob.active === 0) await setFinancialSourceActive(ctx(owner), { source_type: 'opening_balance', active: true, expected_updated_at: ob.updated_at });
  const phone = '+12025551' + (170 + seq++);
  const f = (await createCard(phone, { parent_name: 'Fictional Parent' })).family.id, t = ulid(), c = ulid(), s = ulid();
  await run("INSERT INTO teachers(id,name,gender,max_weekly_minutes,created_at,updated_at) VALUES(?1,'Fake T','male',600,?2,?2)", t, at);
  await run("INSERT INTO children(id,family_id,name,created_at,updated_at) VALUES(?1,?2,'Fake Child',?3,?3)", c, f, at);
  await run("INSERT INTO subscriptions(id,child_id,family_id,teacher_id,package_id,agreed_amount,currency,start_date,schedule_tz,created_at,updated_at) VALUES(?1,?2,?3,?4,'pkg_m30_w2',900,'USD','2026-01-01','Africa/Cairo',?5,?5)", s, c, f, t, at);
  // تاريخ الترحيل بييجي من ساعة السياق (قيد الإصدار بيوم الإصدار)، فبنبني الفاتورة بساعة التاريخ المطلوب.
  const when = new Date(postedAt + 'T12:00:00.000Z');
  const d = await createInvoiceDraft(ctxAt(admin, when), { family_id: f, period_start: '2026-01-01', period_end: '2026-02-01', due_date: postedAt, invoice_date: postedAt, currency: 'USD', discount: { mode: 'amount', value: 0 }, lines: [{ subscription_id: s, currency: 'USD', amount: 900, discount: { mode: 'amount', value: 0 } }] } as never);
  const inv = await confirmInvoiceDraft(ctxAt(admin, when), { draft_id: d.draft_id });
  return { family_id: f, invoice_id: inv.invoice_id };
}

it('posts the remaining balance at the transition date as 1040 receivable against 3010 equity, once', async () => {
  const b = await fixture('2026-11-15');
  const first = await postInvoiceOpeningBalance(ctx(owner), { invoice_id: b.invoice_id }) as { journal_id: string; amount: number; currency: string; already: boolean };
  expect(first).toMatchObject({ amount: 900, currency: 'USD', already: false });
  const lines = (await env.DB.prepare('SELECT account_id,debit,credit FROM journal_lines WHERE entry_id=?1 ORDER BY account_id').bind(first.journal_id).all<{ account_id: string; debit: number; credit: number }>()).results;
  expect(lines).toEqual([{ account_id: 'la_opening_equity', debit: 0, credit: 900 }, { account_id: 'la_receivable', debit: 900, credit: 0 }]);
  const entry = await env.DB.prepare('SELECT posting_date,currency,source_type,source_id,status FROM journal_entries WHERE id=?1').bind(first.journal_id).first<{ posting_date: string; currency: string; source_type: string; source_id: string; status: string }>();
  expect(entry).toMatchObject({ posting_date: '2026-12-01', currency: 'USD', source_type: 'opening_balance', source_id: b.invoice_id, status: 'posted' });
  // تشغيل تاني: نفس القيد ومفيش صف تاني ولا قيد تاني
  const again = await postInvoiceOpeningBalance(ctx(owner), { invoice_id: b.invoice_id }) as { journal_id: string; already: boolean };
  expect(again).toMatchObject({ journal_id: first.journal_id, already: true });
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM invoice_opening_balances WHERE invoice_id=?1").bind(b.invoice_id).first<{ n: number }>())!.n).toBe(1);
  expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM journal_entries WHERE source_type='opening_balance' AND source_id=?1").bind(b.invoice_id).first<{ n: number }>())!.n).toBe(1);
});

it('refuses an invoice issued on or after the transition date, and refuses a non-owner', async () => {
  const b = await fixture('2026-12-01');
  await expect(postInvoiceOpeningBalance(ctx(owner), { invoice_id: b.invoice_id })).rejects.toThrow(/الفاتورة مش موجودة/);
  const before = await fixture('2026-11-20');
  await expect(postInvoiceOpeningBalance(ctx(admin), { invoice_id: before.invoice_id })).rejects.toThrow(/ledger administration required/i);
});
