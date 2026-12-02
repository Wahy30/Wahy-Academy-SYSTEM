// HTTP adapters for the finance screens (docs/CLAUDE-CODE-API-REQUESTS.md). No business logic: gate → strict input → service.
import type { RouteHandler } from '../../contracts/module';
import { readJson, invalid } from './validation';
import { financeCtx, ownTeacher, pathId, noQuery, body } from './finance-auth';
import { readPriceConfirmation,confirmPrice } from './price-confirmation';
import { listPrices, createPrice, withdrawPrice } from './prices';
import * as inv from './finance-invoice';
import * as exp from './finance-expense';
import * as pay from './finance-payroll';
import { listFinancialSources, setFinancialSourceActive } from './ledger-catalog';
import { code as ledgerCode } from './ledger-common';

// ── Invoice (gate I) ──
export const invoiceDiscountPolicy: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.invoicePolicy(ctx)); };
export const createInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.createDraftIdempotent(ctx, await readJson(c.req.raw))); };
export const listInvoiceDraftsRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.listOpenDrafts(ctx)); };
export const readInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.readDraftView(ctx, pathId(c))); };
export const reviseInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); const id = pathId(c); return c.json(await inv.reviseDraft(ctx, id, await readJson(c.req.raw))); };
export const cancelInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); const id = pathId(c); return c.json(await inv.cancelDraft(ctx, id, await readJson(c.req.raw))); };
export const voidInvoiceRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'I'); noQuery(c); const id = pathId(c), payload = await readJson(c.req.raw);
  const p = ctx.auth.principal, { def } = await import('./module'), { TxImpl } = await import('../../worker/tx');
  let first = true;
  // each money step commits in its own transaction: the request transaction serves the first step, a fresh one (same actor, same module) every later step
  const next = () => { if (first) { first = false; return ctx; } return { ...ctx, now: new Date(), tx: new TxImpl({ db: c.env.DB, module: def, actor: ctx.tx.actor, userId: p.kind === 'user' ? p.userId : null, requestId: c.var.requestId, now: () => new Date() }) }; };
  return c.json(await inv.voidInvoice(ctx, id, payload, next));
};
export const confirmInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); const id = pathId(c); return c.json(await inv.confirmDraft(ctx, id, await readJson(c.req.raw))); };

// ── General expense (gate E; addendum: route key billing.recordPayment) ──
export const expenseCategoriesRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); return c.json(await exp.expenseCategories(ctx)); };
export const createExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); return c.json(await exp.createExpenseRoute(ctx, await readJson(c.req.raw))); };
export const listExpenseDraftsRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); return c.json(await exp.listExpenseDrafts(ctx)); };
export const readExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); return c.json(await exp.readExpenseRoute(ctx, pathId(c))); };
export const reviseExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); const id = pathId(c); return c.json(await exp.reviseExpenseRoute(ctx, id, await readJson(c.req.raw))); };
export const confirmExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); const id = pathId(c); return c.json(await exp.confirmExpenseRoute(ctx, id, await readJson(c.req.raw))); };
export const voidExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); const id = pathId(c); return c.json(await exp.voidExpenseRoute(ctx, id, await readJson(c.req.raw))); };
export const cancelExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); const id = pathId(c); return c.json(await exp.cancelExpenseRoute(ctx, id, await readJson(c.req.raw))); };
// ── Manual ad spend (gate A: owner only; ledgerAuth is NOT widened to marketing/admin) ──
export const adSpendAccountsRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'AR'); noQuery(c); return c.json(await exp.adSpendAccounts(ctx)); };
export const createManualAdSpendAccountRoute: RouteHandler = async c => {
  const ctx = await financeCtx(c, 'A');
  noQuery(c);
  return c.json(await exp.createManualAdSpendAccount(ctx, await readJson(c.req.raw)), 201);
};
export const manualAdSpendRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'A'); noQuery(c); return c.json(await exp.manualAdSpend(ctx, await readJson(c.req.raw))); };

// ── Payroll (PR read / PW write / PO teacher-own). Static routes are registered before /:id. ──
export const listPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PR'); return c.json(await pay.listPayroll(ctx, noQuery(c, ['limit', 'cursor']))); };
export const listOwnPayrollRoute: RouteHandler = async (c) => { const own = await ownTeacher(c); return c.json(await pay.listOwnPayroll(own.db, own.teacherId, noQuery(c, ['limit', 'cursor']))); };
export const payrollCategoriesRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); return c.json(await pay.payrollCategories(ctx)); };
export const readPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PR'); noQuery(c); return c.json(await pay.readPayrollDetail(ctx, pathId(c))); };
export const createPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); return c.json(await pay.createPayrollRoute(ctx, await readJson(c.req.raw))); };
export const revisePayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); const id = pathId(c); return c.json(await pay.revisePayrollRoute(ctx, id, await readJson(c.req.raw))); };
export const confirmPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); const id = pathId(c); return c.json(await pay.confirmPayrollRoute(ctx, id, await readJson(c.req.raw))); };
export const cancelPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); const id = pathId(c); return c.json(await pay.cancelPayrollRoute(ctx, id, await readJson(c.req.raw))); };
export const payPayrollRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'PW'); noQuery(c); const id = pathId(c); return c.json(await pay.payPayrollRoute(ctx, id, await readJson(c.req.raw))); };
// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const readPriceConfirmationRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await readPriceConfirmation(ctx,c.req.param('id')));};
export const confirmPriceRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await confirmPrice(ctx,c.req.param('id'),await readJson(c.req.raw)));};
// Packages and prices screen: owner/admin (gate I); confirmation stays owner-only.
export const listPricesRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await listPrices(ctx));};
export const createPriceRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await createPrice(ctx,await readJson(c.req.raw)),201);};
export const withdrawPriceRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await withdrawPrice(ctx,c.req.param('id')!,await readJson(c.req.raw)));};

// ── Ledger source switches (gate L: owner only). Turning a source on lets confirm/post write journals for it. ──
export const ledgerSourcesRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'L'); noQuery(c); return c.json(await listFinancialSources(ctx)); };
export const setLedgerSourceRoute: RouteHandler = async (c) => {
  const ctx = await financeCtx(c, 'L'); noQuery(c);
  const source_type = ledgerCode(c.req.param('code')), b = body(await readJson(c.req.raw));
  const badKey = Object.keys(b).find((k) => k !== 'active' && k !== 'expected_updated_at');
  if (badKey) return invalid(`invalid ledger fields: unknown field ${badKey}`);
  if (typeof b.expected_updated_at !== 'string') return invalid('invalid ledger fields: missing field expected_updated_at');
  return c.json(await setFinancialSourceActive(ctx, { source_type, active: b.active, expected_updated_at: b.expected_updated_at }));
};
