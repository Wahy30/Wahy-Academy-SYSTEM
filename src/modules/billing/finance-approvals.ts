// قرار الأغلبية 6 ديسمبر 2026 — قرار 3 و4 لدور المحاسب.
// 3) حد المالك بالجنيه (افتراضي 5000، من الإعدادات) بيتطبق على إجمالي العملية + بنودها المرتبطة، وبسعر صرف مثبّت وقت العملية.
// 4) الإدارة تعتمد عند الحد أو تحته بشرطين: ميكونش هي اللي جهّزت، وسبب مكتوب. فوق الحد ينتظر المالك.
// السجل في finance_approval_requests + finance_approvals (append-only) — مين اعتمد وإمتى وبإيه سبب وبأي سعر.
import { ApiError } from '../../contracts/api';
import { CONFIG_REGISTRY } from '../../config/registry';
import { resolveConfigValue } from '../../config/read';
import { cairoToday } from '../../shared/time';
import { ulid } from '../../shared/ulid';
import { conflict, invalid } from './validation';
import { ledgerMakerAuth, sourceId } from './ledger-common';
import type { Ctx } from './service';

export const OWNER_APPROVAL_LIMIT_KEY = 'finance.owner_approval_limit_egp';
export const APPROVAL_OPERATIONS = ['payroll', 'expense', 'credit_note', 'refund', 'invoice'] as const;
export type ApprovalOperation = typeof APPROVAL_OPERATIONS[number];
const SCALE = 1_000_000;
const safe = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;

/** الحد بالجنيه من الإعدادات (نفس قيمة الشاشة)، وبيرجع بالقروش. */
export async function ownerApprovalLimitMinor(db: D1Database): Promise<number> {
  const def = CONFIG_REGISTRY.find((d) => d.key === OWNER_APPROVAL_LIMIT_KEY)!;
  const row = await db.prepare('SELECT value_json FROM settings WHERE key=?1 AND deleted_at IS NULL').bind(OWNER_APPROVAL_LIMIT_KEY).first<{ value_json: string }>();
  const egp = Number(resolveConfigValue(def, row?.value_json ?? null));
  if (!Number.isSafeInteger(egp) || egp < 0) return conflict('approval limit is invalid');
  return egp * 100;
}

/** مكافئ الجنيه بسعر الصرف المثبّت على تاريخ العملية. مفيش سعر ← رفض برسالة واضحة (قرار 3.4). */
export async function egpEquivalent(db: D1Database, currency: string, amountMinor: number, onDate: string): Promise<{ amount_egp_minor: number; egp_rate_scaled: number | null }> {
  if (!safe(amountMinor)) return conflict('approval amount is invalid');
  if (currency === 'EGP') return { amount_egp_minor: amountMinor, egp_rate_scaled: null };
  if (currency !== 'USD') return conflict('approval currency is not supported');
  const rate = await db.prepare("SELECT rate_scaled FROM exchange_rates WHERE from_currency='USD' AND to_currency='EGP' AND effective_date<=?1 ORDER BY effective_date DESC, id DESC LIMIT 1").bind(onDate).first<{ rate_scaled: number }>();
  if (!rate || !Number.isSafeInteger(rate.rate_scaled) || rate.rate_scaled <= 0)
    return conflict('مفيش سعر صرف مثبت للدولار قبل تاريخ العملية. سجّل سعر الصرف في «أسعار الصرف» وبعدها أعد المحاولة.','invalid_state');
  // المبالغ الكبيرة جدًا بتتحسب بالـBigInt وتتقصّ عند أكبر عدد آمن — النتيجة إنها «فوق الحد» أكيد،
  // ومن غير ما نفشل عملية صحيحة بسبب حدود الحساب.
  const raw = (BigInt(amountMinor) * BigInt(rate.rate_scaled) + BigInt(SCALE / 2)) / BigInt(SCALE);
  const egp = raw > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(raw);
  return { amount_egp_minor: egp, egp_rate_scaled: rate.rate_scaled };
}

export interface ApprovalRequestInput {
  operation_type: ApprovalOperation; operation_id: string; operation_version: number;
  currency: string; amount_minor: number; prepared_by: string; on_date?: string;
  requested_by?: string | null; summary?: unknown;
}
export interface ApprovalRequestRow {
  id: string; operation_type: ApprovalOperation; operation_id: string; operation_version: number;
  currency: string; amount_minor: number; egp_rate_scaled: number | null; amount_egp_minor: number;
  limit_egp_minor: number; required_role: 'owner' | 'admin'; prepared_by: string; created_at: string;
  requested_by?: string | null; summary_json?: string | null;
}

/** بيسجّل طلب الموافقة (مرة واحدة لكل عملية/نسخة) ويحدد مين يقدر يعتمد. */
export async function stageApprovalRequest(ctx: Ctx, input: ApprovalRequestInput): Promise<ApprovalRequestRow> {
  if (!(APPROVAL_OPERATIONS as readonly string[]).includes(input.operation_type)) return invalid('invalid approval operation');
  if (!Number.isSafeInteger(input.operation_version) || input.operation_version < 1) return invalid('invalid approval version');
  const operation_id = sourceId(input.operation_id);
  const on_date = input.on_date ?? cairoToday(ctx.now);
  // الفاتورة خارج حد المالك (قرار 3): الإدارة أو المالك يعتمدوا، ومفيش سعر صرف مطلوب.
  const isInvoice = input.operation_type === 'invoice';
  const { amount_egp_minor, egp_rate_scaled } = isInvoice ? { amount_egp_minor: input.currency === 'EGP' ? input.amount_minor : 0, egp_rate_scaled: null } : await egpEquivalent(ctx.db, input.currency, input.amount_minor, on_date);
  const limit_egp_minor = await ownerApprovalLimitMinor(ctx.db);
  const required_role: 'owner' | 'admin' = !isInvoice && amount_egp_minor > limit_egp_minor ? 'owner' : 'admin';
  const existing = await ctx.db.prepare('SELECT * FROM finance_approval_requests WHERE operation_type=?1 AND operation_id=?2 AND operation_version=?3').bind(input.operation_type, operation_id, input.operation_version).first<ApprovalRequestRow>();
  if (existing) {
    // نفس الطلب اتعاد — لازم يطابق نفس الأرقام، وإلا العملية اتغيرت بعد الطلب.
    if (existing.amount_minor !== input.amount_minor || existing.currency !== input.currency || existing.amount_egp_minor !== amount_egp_minor)
      return conflict('approval request differs from the recorded operation', 'record_changed');
    return existing;
  }
  const id = ulid();
  const row: ApprovalRequestRow = { id, operation_type: input.operation_type, operation_id, operation_version: input.operation_version, currency: input.currency, amount_minor: input.amount_minor, egp_rate_scaled, amount_egp_minor, limit_egp_minor, required_role, prepared_by: input.prepared_by, created_at: ctx.now.toISOString() };
  const summary_json = input.summary === undefined ? null : JSON.stringify(input.summary);
  row.requested_by = input.requested_by ?? null; row.summary_json = summary_json;
  ctx.tx.run('INSERT INTO finance_approval_requests(id,operation_type,operation_id,operation_version,currency,amount_minor,egp_rate_scaled,amount_egp_minor,limit_egp_minor,required_role,prepared_by,created_at,requested_by,summary_json,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)',
    [id, row.operation_type, operation_id, row.operation_version, row.currency, row.amount_minor, egp_rate_scaled, amount_egp_minor, limit_egp_minor, required_role, input.prepared_by, row.created_at, row.requested_by, summary_json, ctx.tx.actor],
    { entity: 'finance_approval_requests', entityId: id, action: 'request', after: { operation_type: row.operation_type, operation_id, operation_version: row.operation_version, currency: row.currency, amount_minor: row.amount_minor, amount_egp_minor, limit_egp_minor, required_role } });
  return row;
}

export interface DecisionInput { request_id: string; decision: 'approved' | 'rejected'; reason_code?: string | null; reason_text?: string | null }

/** قرار الموافقة: المالك دايمًا، والإدارة بس تحت الحد أو عنده + مش هي اللي جهّزت + سبب مكتوب. */
export async function decideApproval(ctx: Ctx, input: DecisionInput, staged?: ApprovalRequestRow) {
  const p = ctx.auth.principal;
  if (p.kind !== 'user') throw new ApiError('forbidden', 'approval requires a signed-in user', 'not_permitted');
  if (input.decision !== 'approved' && input.decision !== 'rejected') return invalid('invalid approval decision');
  const request_id = sourceId(input.request_id);
  // الطلب اللي لسه متسجل في نفس المعاملة مش متقرؤوش من الداتابيز قبل الكوميت، فبيتبعت جاهز.
  const request = staged && staged.id === request_id ? staged : await ctx.db.prepare('SELECT * FROM finance_approval_requests WHERE id=?1').bind(request_id).first<ApprovalRequestRow>();
  if (!request) return conflict('approval request unavailable', 'invalid_state');
  const decided = await ctx.db.prepare('SELECT id FROM finance_approvals WHERE request_id=?1').bind(request_id).first<{ id: string }>();
  if (decided) return conflict('approval request already decided', 'invalid_state');
  const actor = ctx.tx.actor;
  if (p.role !== 'owner') {
    if (request.required_role === 'owner') throw new ApiError('forbidden', 'العملية فوق حد المالك — محتاجة موافقة المالك نفسه.', 'not_permitted');
    if (request.prepared_by === actor) throw new ApiError('forbidden', 'المنشئ لا يعتمد بنفسه', 'maker_checker');
  }
  const reason = typeof input.reason_text === 'string' ? input.reason_text.trim() : '';
  const code = typeof input.reason_code === 'string' ? input.reason_code.trim() : '';
  // السبب المكتوب: نص حر أو كود من قاموس الأسباب المعتمد — الاتنين مسجّلين في finance_approvals.
  if (p.role !== 'owner' && request.operation_type !== 'invoice' && reason.length < 3 && code.length < 3) return invalid('سبب الموافقة مطلوب (3 حروف على الأقل).', 'field_required', 'reason_text');
  if (reason.length > 500) return invalid('reason_text is too long', 'field_invalid_format', 'reason_text');
  const id = ulid();
  ctx.tx.run('INSERT INTO finance_approvals(id,request_id,decision,reason_code,reason_text,decided_by,created_at,created_by) VALUES(?1,?2,?3,?4,?5,?6,?7,?6)',
    [id, request_id, input.decision, input.reason_code ?? null, reason || null, actor, ctx.now.toISOString()],
    { entity: 'finance_approvals', entityId: id, action: input.decision, after: { request_id, decision: input.decision, reason_code: input.reason_code ?? null, reason_text: reason || null } });
  return { approval_id: id, request_id, decision: input.decision };
}

/** قفل المسودة بعد طلب الاعتماد (قرار 4): لو فيه طلب موافقة متسجل على نسخة المسودة الحالية، التعديل ممنوع.
 * وأي تعديل فعلي بينشئ نسخة جديدة من غير طلب — يعني المراجعة بتتصفّر تلقائيًا والتأكيد بيطلب اعتمادًا جديدًا على النسخة الجديدة. */
export async function guardDraftApprovalLock(ctx: Ctx, operation_type: ApprovalOperation, operation_id: string, draft_version: number) {
  // طلب الاعتماد بيتسجل على نسخة التأكيد (نسخة المسودة + 1) — نفس المفتاح اللي مسار الاعتماد بيستخدمه.
  const existing = await ctx.db.prepare('SELECT 1 FROM finance_approval_requests WHERE operation_type=?1 AND operation_id=?2 AND operation_version=?3').bind(operation_type, operation_id, draft_version + 1).first();
  if (existing) return conflict('المسودة اتقدمت للاعتماد ومقفولة للتعديل. أي تعديل محتاج مسودة جديدة بطلب موافقة جديد.', 'invalid_state');
  return true;
}

const FACT_KEYS: Record<string, string[]> = {
  payroll: ['category_code', 'currency', 'amount', 'period_start', 'period_end', 'teacher_id'],
  expense: ['category_code', 'currency', 'amount', 'expense_date', 'payee_label', 'description', 'receipt_ref'],
  credit_note: ['invoice_id', 'amount', 'currency', 'reason_code'],
  invoice: ['family_id', 'currency', 'subtotal', 'discount_total', 'total', 'period_start', 'period_end', 'due_date'],
};

/** تأكيد الفاتورة بيسجّل قرار «اعتمد» على طلب الاعتماد المفتوح (لو المحاسب طلبه) في نفس المعاملة. */
export async function recordInvoiceDecision(ctx: Ctx, draft_id: string) {
  const req = await ctx.db.prepare("SELECT * FROM finance_approval_requests WHERE operation_type='invoice' AND operation_id=?1 AND operation_version=1").bind(draft_id).first<ApprovalRequestRow>();
  if (!req) return null;
  const decided = await ctx.db.prepare('SELECT id FROM finance_approvals WHERE request_id=?1').bind(req.id).first();
  if (decided) return null;
  return decideApproval(ctx, { request_id: req.id, decision: 'approved' }, req);
}

async function requestInvoiceApproval(ctx: Ctx, id: string) {
  const d = await ctx.db.prepare('SELECT d.*,s.status AS state_status FROM invoice_drafts d JOIN invoice_draft_state s ON s.draft_id=d.id WHERE d.id=?1').bind(id).first<Record<string, unknown>>();
  if (!d || d.state_status !== 'draft') return conflict('only a draft can be sent for approval', 'invalid_state');
  const keys = FACT_KEYS.invoice!;
  const current: Record<string, unknown> = {}; for (const k of keys) current[k] = d[k] ?? null;
  const prev = d.parent_id ? await ctx.db.prepare('SELECT * FROM invoice_drafts WHERE id=?1').bind(String(d.parent_id)).first<Record<string, unknown>>() : null;
  const changes = prev ? keys.filter((k) => (prev[k] ?? null) !== current[k]).map((k) => ({ field: k, before: prev[k] ?? null, after: current[k] })) : [];
  const request = await stageApprovalRequest(ctx, { operation_type: 'invoice', operation_id: id, operation_version: 1, currency: String(current.currency), amount_minor: Number(current.total), prepared_by: String(d.created_by), on_date: String(d.period_end), requested_by: ctx.tx.actor, summary: { draft_version: 1, facts: current, changes, first_version: !prev } });
  await ctx.tx.commit();
  return { request_id: request.id, operation_type: 'invoice', operation_id: id, required_role: request.required_role, locked: true };
}
/** المحاسب (أو أي صانع مسودة) بيطلب الاعتماد: بيتسجل طلب على نسخة التأكيد بملخص التغيير، والمسودة بتتقفل للتعديل.
 * التعديل بعد كده ممنوع؛ لو المسودة اتغيرت لازم نسخة جديدة وطلب جديد. القرار نفسه للمالك أو الإدارة (مش للي أنشأ أو عدّل). */
export async function requestApproval(ctx: Ctx, input: { operation_type: ApprovalOperation; operation_id: string }) {
  const p = ctx.auth.principal;
  if (p.kind !== 'user' || !['owner', 'admin', 'accountant'].includes(p.role)) throw new ApiError('forbidden', 'approval request requires a signed-in finance user', 'not_permitted');
  await ledgerMakerAuth(ctx);
  const type = input.operation_type;
  if (type !== 'payroll' && type !== 'expense' && type !== 'credit_note' && type !== 'invoice') return invalid('invalid approval operation');
  const id = sourceId(input.operation_id);
  if (type === 'invoice') return requestInvoiceApproval(ctx, id);
  const hist = type === 'payroll' ? 'payroll_history' : type === 'expense' ? 'expense_history' : 'credit_note_history';
  const idCol = type === 'payroll' ? 'payroll_id' : type === 'expense' ? 'expense_id' : 'note_id';
  const head = type === 'payroll' ? 'payroll_documents' : type === 'expense' ? 'expenses' : 'credit_notes';
  const latest = await ctx.db.prepare(`SELECT * FROM ${hist} WHERE ${idCol}=?1 ORDER BY version DESC LIMIT 1`).bind(id).first<Record<string, unknown>>();
  if (!latest || latest.status !== 'draft') return conflict('only a draft can be sent for approval', 'invalid_state');
  const facts = type === 'credit_note'
    ? await ctx.db.prepare('SELECT invoice_id,amount,currency,reason_code,created_by FROM credit_notes WHERE id=?1').bind(id).first<Record<string, unknown>>()
    : latest;
  const owner = await ctx.db.prepare(`SELECT created_by FROM ${head} WHERE id=?1`).bind(id).first<{ created_by: string }>();
  if (!facts || !owner) return conflict('approval operation unavailable', 'invalid_state');
  const version = Number(latest.version);
  const keys = FACT_KEYS[type]!;
  const prev = version > 1 ? await ctx.db.prepare(`SELECT * FROM ${hist} WHERE ${idCol}=?1 AND version=?2`).bind(id, version - 1).first<Record<string, unknown>>() : null;
  const current: Record<string, unknown> = {}; for (const k of keys) current[k] = facts[k] ?? null;
  const changes = prev ? keys.filter((k) => (prev[k] ?? null) !== current[k]).map((k) => ({ field: k, before: prev[k] ?? null, after: current[k] })) : [];
  const onDate = type === 'payroll' ? String(latest.period_end) : type === 'expense' ? String(latest.expense_date) : undefined;
  const request = await stageApprovalRequest(ctx, { operation_type: type, operation_id: id, operation_version: version + 1, currency: String(current.currency), amount_minor: Number(current.amount), prepared_by: owner.created_by, ...(onDate ? { on_date: onDate } : {}), requested_by: ctx.tx.actor, summary: { draft_version: version, facts: current, changes, first_version: version === 1 } });
  await ctx.tx.commit();
  return { request_id: request.id, operation_type: type, operation_id: id, required_role: request.required_role, locked: true };
}

/** بوابة الاعتماد داخل مسارات maker-checker: بتسجّل الطلب وتتحقق من صلاحية المعتمد وتكتب القرار في نفس المعاملة. */
export async function approveWithinLimit(ctx: Ctx, input: ApprovalRequestInput & { reason_text?: string | null; reason_code?: string | null }) {
  const request = await stageApprovalRequest(ctx, input);
  const result = await decideApproval(ctx, { request_id: request.id, decision: 'approved', reason_text: input.reason_text ?? null, reason_code: input.reason_code ?? null }, request);
  return { request, ...result };
}

export async function listApprovals(ctx: Ctx, limit = 50) {
  const rows = (await ctx.db.prepare(`SELECT r.id AS request_id,r.operation_type,r.operation_id,r.operation_version,r.currency,r.amount_minor,r.amount_egp_minor,r.limit_egp_minor,r.required_role,r.prepared_by,r.created_at,r.requested_by,r.summary_json,
      a.id AS approval_id,a.decision,a.reason_code,a.reason_text,a.decided_by,a.created_at AS decided_at
    FROM finance_approval_requests r LEFT JOIN finance_approvals a ON a.request_id=r.id
    ORDER BY r.created_at DESC, r.id DESC LIMIT ?1`).bind(limit).all<Record<string, unknown>>()).results;
  return { rows };
}
