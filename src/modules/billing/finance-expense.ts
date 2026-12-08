// General expense EXP-01..06 + manual ad spend AD-01/02 (docs/CLAUDE-CODE-API-REQUESTS.md §4/§5). Pilot only, owner unconfirmed.
// Adapters over expenses.ts / expense-ledger.ts / ad-spend.ts; projections are allowlisted, no history/journals/payments leak.
import type { Ctx } from './service';
import { REASON_TEXT } from '../../shared/reason-text';
import { conflict, invalid } from './validation';
import { categoryLabel } from './account-labels';
import { EXPENSE_CATEGORY_LIST_SQL, expenseState, createExpense, reviseExpense, cancelExpense } from './expenses';
import { confirmExpense, readExpenseDocument, voidExpense, requireExpenseRead, recordExpensePayment } from './expense-ledger';
import { safeExpenseMetadata, EXPENSE_PAYEES, EXPENSE_DESCRIPTIONS } from './expense-labels';
import { isIsoDate } from '../../shared/time';
import type { ExpenseState } from './expenses';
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
export async function listExpenseDrafts(ctx: Ctx, q: Record<string, string | undefined> = {}) {
  // قرار ٧ ديسمبر ٢٠٢٦: limit (١–١٠٠، الافتراضي ١٠٠) و currency (USD/EGP) — والفلترة الكاملة في
  // /billing/expense-documents. الحد الأعلى مقصود: الصفحة بتحمّل القايمة كلها مرة واحدة.
  const raw = q.limit;
  if (raw !== undefined && (!/^\d{1,3}$/.test(raw) || Number(raw) < 1 || Number(raw) > 100)) return invalid(REASON_TEXT.field_invalid_format,'field_invalid_format','limit');
  const limit = raw === undefined ? 100 : Number(raw);
  const currency = q.currency;
  if (currency !== undefined && currency !== 'USD' && currency !== 'EGP') return invalid(REASON_TEXT.field_invalid_format,'field_invalid_format','currency');
  const rows = (await ctx.db.prepare("SELECT expense_id, version, category_code, currency, amount, expense_date, payee_label, description FROM expense_state WHERE status = 'draft' AND (?1 IS NULL OR currency = ?1) ORDER BY created_at DESC, expense_id DESC LIMIT ?2")
    .bind(currency ?? null, limit + 1)
    .all<{ expense_id: string; version: number; category_code: string; currency: string; amount: number; expense_date: string; payee_label: string; description: string }>()).results;
  const truncated = rows.length > limit;
  return { truncated, rows: rows.slice(0, limit) };
}
/** One statement gives the exact filtered count and page in the same SQLite snapshot.
 * No aggregate money is inferred from a document list or across currencies. */
export async function listExpenseDocuments(ctx: Ctx, q: Record<string, string | undefined>) {
  await requireExpenseRead(ctx);
  const search = q.q?.trim() ?? '', status = q.status ?? '', currency = q.currency ?? '', category = q.category ?? '', from = q.from ?? '', to = q.to ?? '', payee = q.payee ?? '', description = q.description ?? '';
  const int = (v: string | undefined, fallback: number, min: number, max: number) => {
    if (v === undefined) return fallback;
    if (!/^\d{1,15}$/.test(v) || !Number.isSafeInteger(Number(v)) || Number(v)<min || Number(v)>max) return invalid('invalid expense list page','field_invalid_format');
    return Number(v);
  };
  const limit = int(q.limit,80,1,80), offset = int(q.offset,0,0,Number.MAX_SAFE_INTEGER);
  if (search.length>64 || /[\x00-\x1f\x7f]/.test(search) || status && !['draft','confirmed','cancelled','voided'].includes(status) || currency && !['USD','EGP'].includes(currency) || category && !/^[a-z0-9_]{1,64}$/.test(category) || from && !isIsoDate(from) || to && !isIsoDate(to) || from && to && from>to || payee && !EXPENSE_PAYEES.includes(payee as typeof EXPENSE_PAYEES[number]) || description && !EXPENSE_DESCRIPTIONS.includes(description as typeof EXPENSE_DESCRIPTIONS[number])) return invalid('invalid expense list filters','field_invalid_format');
  type Row = Pick<ExpenseState,'expense_id'|'version'|'status'|'category_code'|'currency'|'amount'|'expense_date'|'payee_label'|'description'|'receipt_ref'|'posting_date'> & {category_label: string | null; total: number};
  // قرار 7 ديسمبر 2026: قايمة مصروفات من غير إجمالي مش أداة محاسب. نفس الفلتر بالحرف، وإجمالي لكل عملة
  // على الصفوف الفعلية بس (المسودة والمؤكد؛ الملغي والملغى مش مصروف).
  const FILTERED = `WITH filtered AS (
    SELECT s.expense_id,s.version,s.status,s.category_code,s.currency,s.amount,s.expense_date,s.payee_label,s.description,s.receipt_ref,s.posting_date,
      COALESCE((SELECT h.label FROM financial_category_history h WHERE h.id=s.category_version_id),
      (SELECT h.label FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id WHERE c.code=s.category_code ORDER BY h.version DESC LIMIT 1)) AS category_label
    FROM expense_state s WHERE (?1='' OR instr(lower(s.expense_id),lower(?1))>0 OR instr(lower(s.category_code),lower(?1))>0)
      AND (?2='' OR s.status=?2) AND (?3='' OR s.currency=?3) AND (?4='' OR s.category_code=?4)
      AND (?5='' OR s.expense_date>=?5) AND (?6='' OR s.expense_date<=?6)
      AND (?9='' OR s.payee_label=?9) AND (?10='' OR s.description=?10)
  )`;
  const result = (await ctx.db.prepare(`${FILTERED}, paged AS (SELECT * FROM filtered ORDER BY expense_date DESC,expense_id DESC LIMIT ?7 OFFSET ?8),
  counted AS (SELECT COUNT(*) AS total FROM filtered)
  SELECT counted.total,paged.* FROM counted LEFT JOIN paged ON 1=1 ORDER BY paged.expense_date DESC,paged.expense_id DESC`).bind(search,status,currency,category,from,to,limit,offset,payee,description).all<Row>()).results;
  const total=result[0]?.total;
  if(typeof total!=='number'||!Number.isSafeInteger(total)||total<0) return conflict('expense count unavailable','invalid_state');
  const rows=result.filter(r=>r.expense_id!==null).map(r=>{
    if(!Number.isSafeInteger(r.amount)||r.amount<=0||!Number.isSafeInteger(r.version)||r.version<1) return conflict('expense document invalid','invalid_state');
    const safe=safeExpenseMetadata(r,r.expense_id);
    return {expense_id:r.expense_id,version:r.version,status:r.status,category_code:r.category_code,category_label:categoryLabel(r.category_code,r.category_label)??'غير متاح',currency:r.currency,amount:r.amount,expense_date:r.expense_date,payee_label:safe.payee_label,description:safe.description,posting_date:r.posting_date};
  });
  const totals=(await ctx.db.prepare(`${FILTERED} SELECT s.currency AS currency,SUM(s.amount) AS amount,COUNT(*) AS count
    FROM filtered s WHERE s.status IN ('draft','confirmed') GROUP BY s.currency ORDER BY s.currency`)
    .bind(search,status,currency,category,from,to,limit,offset,payee,description).all<{currency:string;amount:number;count:number}>()).results
    .map(t=>({currency:t.currency,amount:t.amount,count:t.count}));
  return {rows,total,offset,limit,totals};
}
export async function readExpenseRoute(ctx: Ctx, id: string) {
  await existing(ctx, id);
  const r = await readExpenseDocument(ctx, id), e = r.expense, confirmed = e.status === 'confirmed';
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
/** نقص وظيفي (بلاغ QA ٧ ديسمبر ٢٠٢٦): دالة تسجيل دفع المصروف كانت موجودة من غير مسار API، فمصروف معتمد يفضل مفتوح للأبد.
 *  نفس نمط دفعات المرتبات: currency/amount/payment_date/idempotency_key، والمعرّف من المسار ولازم يطابق الجسم. */
export async function payExpenseRoute(ctx: Ctx, id: string, input: unknown) {
  const v = only(bindId(body(input), 'expense_id', id, true), ['expense_id', 'currency', 'amount', 'payment_date', 'idempotency_key']);
  await existing(ctx, id);
  const r = await recordExpensePayment(ctx, v);
  return { expense_payment_id: r.expense_payment_id, journal_id: r.journal_id };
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
