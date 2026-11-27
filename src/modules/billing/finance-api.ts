// HTTP adapters for the finance screens (docs/CLAUDE-CODE-API-REQUESTS.md). No business logic: gate → strict input → service.
import type { RouteHandler } from '../../contracts/module';
import { readJson } from './validation';
import { financeCtx, ownTeacher, pathId, noQuery } from './finance-auth';
import * as inv from './finance-invoice';
import * as exp from './finance-expense';
import * as pay from './finance-payroll';
import * as cn from './finance-credit';

// ── Invoice (gate I) ──
export const invoiceDiscountPolicy: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.invoicePolicy(ctx)); };
export const createInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.createDraftIdempotent(ctx, await readJson(c.req.raw))); };
export const readInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); return c.json(await inv.readDraftView(ctx, pathId(c))); };
export const reviseInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); const id = pathId(c); return c.json(await inv.reviseDraft(ctx, id, await readJson(c.req.raw))); };
export const cancelInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); const id = pathId(c); return c.json(await inv.cancelDraft(ctx, id, await readJson(c.req.raw))); };
export const confirmInvoiceDraftRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'I'); noQuery(c); const id = pathId(c); return c.json(await inv.confirmDraft(ctx, id, await readJson(c.req.raw))); };

// ── General expense (gate E; addendum: route key billing.recordPayment) ──
export const expenseCategoriesRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); return c.json(await exp.expenseCategories(ctx)); };
export const createExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); return c.json(await exp.createExpenseRoute(ctx, await readJson(c.req.raw))); };
export const readExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); return c.json(await exp.readExpenseRoute(ctx, pathId(c))); };
export const reviseExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); const id = pathId(c); return c.json(await exp.reviseExpenseRoute(ctx, id, await readJson(c.req.raw))); };
export const confirmExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); const id = pathId(c); return c.json(await exp.confirmExpenseRoute(ctx, id, await readJson(c.req.raw))); };
export const cancelExpenseRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'E'); noQuery(c); const id = pathId(c); return c.json(await exp.cancelExpenseRoute(ctx, id, await readJson(c.req.raw))); };
// ── Manual ad spend (gate A: owner only; ledgerAuth is NOT widened to marketing/admin) ──
export const adSpendAccountsRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'A'); noQuery(c); return c.json(await exp.adSpendAccounts(ctx)); };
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

// ── Invoice void / credit notes (gate C). Static /billing/correction-invoices precedes /:id/preview. ──
export const correctionInvoicesRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); return c.json(await cn.correctionInvoices(ctx, noQuery(c, ['limit', 'cursor']))); };
export const correctionPreviewRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); const id = pathId(c); return c.json(await cn.preview(ctx, c.env.TOTP_ENC_KEY, id, noQuery(c, ['operation', 'amount', 'currency', 'reason_code', 'draft_id', 'credit_note_id']))); };
export const voidInvoiceRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); const id = pathId(c); return c.json(await cn.voidInvoice(ctx, c.env.TOTP_ENC_KEY, id, await readJson(c.req.raw))); };
export const createCreditNoteRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); return c.json(await cn.createNote(ctx, await readJson(c.req.raw))); };
export const readCreditNoteRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); return c.json(await cn.readNote(ctx, pathId(c))); };
export const confirmCreditNoteRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); const id = pathId(c); return c.json(await cn.confirmNote(ctx, c.env.TOTP_ENC_KEY, id, await readJson(c.req.raw))); };
export const cancelCreditNoteRoute: RouteHandler = async (c) => { const ctx = await financeCtx(c, 'C'); noQuery(c); const id = pathId(c); return c.json(await cn.cancelNote(ctx, id, await readJson(c.req.raw))); };
