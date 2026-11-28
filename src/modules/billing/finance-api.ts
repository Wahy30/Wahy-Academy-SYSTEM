// HTTP adapters for the finance screens (docs/CLAUDE-CODE-API-REQUESTS.md). No business logic: gate → strict input → service.
import type { RouteHandler } from '../../contracts/module';
import { readJson } from './validation';
import { financeCtx, pathId, noQuery } from './finance-auth';
import { readPriceConfirmation,confirmPrice } from './price-confirmation';
import * as inv from './finance-invoice';
import * as exp from './finance-expense';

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

// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
export const readPriceConfirmationRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await readPriceConfirmation(ctx,c.req.param('id')));};
export const confirmPriceRoute:RouteHandler=async c=>{const ctx=await financeCtx(c,'I');noQuery(c);return c.json(await confirmPrice(ctx,c.req.param('id'),await readJson(c.req.raw)));};
