// General expense EXP-01..06 + manual ad spend AD-01/02 (docs/CLAUDE-CODE-API-REQUESTS.md §4/§5). Pilot only, owner unconfirmed.
// Adapters over expenses.ts / expense-ledger.ts / ad-spend.ts; projections are allowlisted, no history/journals/payments leak.
import type { Ctx } from './service';
import { conflict, invalid } from './validation';
import { categoryLabel } from './account-labels';
import { EXPENSE_CATEGORY_LIST_SQL, expenseState, createExpense, reviseExpense, cancelExpense } from './expenses';
import { confirmExpense, readExpense, voidExpense } from './expense-ledger';
import { createAdSpendAccount, enterManualAdSpend } from './ad-spend';
import { body, bindId, notFound } from './finance-auth';

const MAX_ROWS = 500;
export async function categoryRows(ctx: Ctx) {
  const rows = (await ctx.db.prepare(EXPENSE_CATEGORY_LIST_SQL).all<{ code: string; label: string; number: string | null }>()).results;
  if (rows.length > MAX_ROWS) return conflict('category catalog exceeds 500 rows');
  return rows.map((r) => ({ code: r.code, number: r.number ?? null, label: categoryLabel(r.code, r.label) }));
}
export async function expenseCategories(ctx: Ctx) { return { can_manage: true, rows: await categoryRows(ctx) }; }
function only(v: Record<string, unknown>, keys: readonly string[]) {
  if (Object.keys(v).some((k) => !keys.includes(k)) || keys.some((k) => !Object.prototype.hasOwnProperty.call(v, k))) return invalid('invalid expense request fields');
  return v;
}
export async function createExpenseRoute(ctx: Ctx, input: unknown) {
  const r = await createExpense(ctx, only(body(input), ['expense', 'idempotency_key']));
  return { expense_id: r.expense_id, version: r.version };
}
async function existing(ctx: Ctx, id: string) { const e = await expenseState(ctx.db, id); if (!e) return notFound('expense unavailable'); return e; }
/** 02n: قائمة مسودات المصروفات (الأحدث الأول). مسودات فقط وإسقاط محدود: مفيش journal ولا تاريخ ولا مستند. owner/admin بنفس بوابة باقي مسارات المصروفات. */
export async function listExpenseDrafts(ctx: Ctx) {
  const rows = (await ctx.db.prepare("SELECT expense_id, version, category_code, currency, amount, expense_date, payee_label, description FROM expense_state WHERE status = 'draft' ORDER BY created_at DESC, expense_id DESC LIMIT 101")
    .all<{ expense_id: string; version: number; category_code: string; currency: string; amount: number; expense_date: string; payee_label: string; description: string }>()).results;
  const truncated = rows.length > 100;
  return { truncated, rows: rows.slice(0, 100) };
}
export async function readExpenseRoute(ctx: Ctx, id: string) {
  await existing(ctx, id);
  const r = await readExpense(ctx, id), e = r.expense, confirmed = e.status === 'confirmed';
  return {
    expense: { expense_id: e.expense_id, version: e.version, status: e.status, category_code: e.category_code, currency: e.currency, amount: e.amount, expense_date: e.expense_date, payee_label: e.payee_label, description: e.description, receipt_ref: e.receipt_ref,
      journal_id: e.status === 'draft' || e.status === 'cancelled' ? null : e.journal_id, posting_date: e.status === 'draft' || e.status === 'cancelled' ? null : e.posting_date },
    payment_status: r.payment_status, paid_amount: confirmed ? r.paid_amount : null, outstanding: confirmed ? r.outstanding : null,
  };
}
export async function reviseExpenseRoute(ctx: Ctx, id: string, input: unknown) {
  const v = only(bindId(body(input), 'expense_id', id, true), ['expense_id', 'expected_version', 'expense']);await existing(ctx, id);
  const r = await reviseExpense(ctx, v);return { expense_id: r.expense_id, version: r.version };
}
/** deferral_reason must be present and null: no automatic or caller-chosen deferral on this screen; locked = 409 from the service. */
export async function confirmExpenseRoute(ctx: Ctx, id: string, input: unknown) {
  const v = only(bindId(body(input), 'expense_id', id, true), ['expense_id', 'expected_version', 'deferral_reason']);
  if (v.deferral_reason !== null) return invalid('deferral not permitted on this route');
  await existing(ctx, id);
  const r = await confirmExpense(ctx, v);return { expense_id: r.expense_id, version: r.version, journal_id: r.journal_id };
}
export async function voidExpenseRoute(ctx: Ctx, id: string, input: unknown) {
  const v = only(bindId(body(input), 'expense_id', id, true), ['expense_id', 'expected_version', 'reason_code']);await existing(ctx, id);
  const r = await voidExpense(ctx, v);return { expense_id: r.expense_id, version: r.version, journal_id: r.journal_id };
}
export async function cancelExpenseRoute(ctx: Ctx, id: string, input: unknown) {
  const v = only(bindId(body(input), 'expense_id', id, true), ['expense_id', 'expected_version', 'reason_code']);await existing(ctx, id);
  const r = await cancelExpense(ctx, v);return { expense_id: r.expense_id, version: r.version };
}
// ── Manual ad spend (gate A, owner only) ──
export async function adSpendAccounts(ctx: Ctx) {
  const rows = (await ctx.db.prepare('SELECT id,platform,currency,sync_start_date FROM ad_spend_account_state WHERE active=1 ORDER BY id LIMIT 501').all<{ id: string; platform: string; currency: string; sync_start_date: string | null }>()).results;
  if (rows.length > MAX_ROWS) return conflict('ad account list exceeds 500 rows');
  // Safe label: platform code + currency only, never the external platform account id or any token.
  return { can_enter_manual: ctx.auth.principal.kind === 'user' && ctx.auth.principal.role === 'owner', rows: rows.map((r) => ({ id: r.id, label: r.platform + ' · ' + r.currency, currency: r.currency, sync_start_date: r.sync_start_date })) };
}
export async function createManualAdSpendAccount(ctx: Ctx, input: unknown) {
  const v = only(body(input), ['account_id']);
  if (typeof v.account_id !== 'string' || !/^(act_)?[0-9]{8,32}$/.test(v.account_id)) {
    return invalid('invalid Meta ad account ID');
  }
  return createAdSpendAccount(ctx, {
    platform: 'meta',
    platform_account_id: v.account_id.replace(/^act_/, ''),
    currency: 'EGP',
    sync_start_date: null,
    active: true,
  });
}
export async function manualAdSpend(ctx: Ctx, input: unknown) {
  const v = only(body(input), ['account_id', 'day', 'campaign_key', 'currency', 'amount', 'kind', 'reason_code', 'idempotency_key']);
  if (v.campaign_key !== 'account') return invalid('manual spend is an account-level daily total');
  const r = await enterManualAdSpend(ctx, v, { requireOpenPeriod: true });
  return { entry_id: r.entry_id };
}
