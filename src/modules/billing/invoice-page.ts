// صفحة الفاتورة (التصميم المقفول #18) — قرار أحمد (رِلي المنسق 1:40 ص، 4 Dec 2026).
// قراءة واحدة بترجع المستند + الدفعات + الإشعارات + أرصدة الأسرة + أهلية كل فعل محسوبة على السيرفر،
// عشان الشاشة ما تحتاجش تلف على أكتر من مصدر وتقرر الأهلية بنفسها (الخادم هو الحكم، والفعل غير المؤهل بيتعطّل بسبب آمن).
// الصلاحيات: billing.read للمستند (زي شاشة الفاتورة الحالية)، وbilling.recordPayment لبيانات الفلوس،
// billing.voidInvoice للإلغاء/الإرجاع، billing.readLedger للقيود، billing.notes للملاحظات. الفعل غير المصرّح به مبيتبعتش أصلاً.
import { ApiError } from '../../contracts/api';
import { scopeFor, type Permission } from '../../contracts/permissions';
import { ulid } from '../../shared/ulid';
import type { Ctx } from './service';
import { invoiceDocument } from './service';
import { invalid, isId } from './validation';
import { readInvoiceActivity } from './ledger-audit';

export interface ActionView { visible: boolean; allowed: boolean; reason?: string }
type Actions = Record<'edit_draft' | 'cancel_draft' | 'record_payment' | 'apply_credit' | 'credit_note' | 'return_to_draft' | 'preview' | 'note' | 'ledger', ActionView>;

const PAYMENTS_SQL = `SELECT p.id,p.reference,p.paid_at,p.amount,p.currency,p.kind,
  EXISTS(SELECT 1 FROM payment_reversals r JOIN payment_reversal_receipts s ON s.id=r.id WHERE r.payment_id=p.id) AS reversed
  FROM payment_allocations a JOIN payments p ON p.id=a.payment_id
  WHERE a.invoice_id=?1 AND a.deleted_at IS NULL AND p.deleted_at IS NULL
  ORDER BY p.paid_at,p.id LIMIT 200`;
const CREDIT_NOTES_SQL = `SELECT n.id,n.reference,n.amount,n.currency,n.reason_code,n.created_at,n.created_by,h.status,h.debt_reduction,h.credit_amount
  FROM credit_notes n JOIN credit_note_history h ON h.note_id=n.id AND h.version=(SELECT MAX(x.version) FROM credit_note_history x WHERE x.note_id=n.id)
  WHERE n.invoice_id=?1 ORDER BY n.created_at,n.id LIMIT 50`;
const LOTS_SQL = `SELECT l.id,l.source_type,l.source_id,l.currency,l.original_amount,l.balance,
  COALESCE((SELECT SUM(a.amount) FROM refund_approvals a WHERE a.credit_lot_id=l.id AND NOT EXISTS(SELECT 1 FROM refunds r WHERE r.approval_id=a.id) AND NOT EXISTS(SELECT 1 FROM refund_approval_cancellations c WHERE c.approval_id=a.id)),0) AS reserved
  FROM credit_balance_lots l WHERE l.family_id=?1 AND l.currency=?2 ORDER BY l.id LIMIT 201`;
const MANAGED_SQL = "SELECT 1 FROM invoice_draft_history h WHERE h.invoice_id=?1 AND h.status='confirmed' AND NOT EXISTS(SELECT 1 FROM invoice_draft_history x WHERE x.draft_id=h.draft_id AND x.version=3)";
const PENDING_REQUEST_SQL = "SELECT 1 FROM payment_request_allocations a JOIN payment_requests r ON r.id=a.request_id WHERE a.invoice_id=?1 AND a.deleted_at IS NULL AND r.deleted_at IS NULL AND r.status='pending' LIMIT 1";
const INVOICE_NOTES_SQL = 'SELECT id,body,created_by,created_at FROM invoice_notes WHERE invoice_id=?1 ORDER BY created_at DESC,id DESC LIMIT 50';

/** دور المستخدم الحالي + هل عنده الصلاحية على مستوى كل الحسابات (نفس مصدر باقي شاشات الحسابات). */
function grants(ctx: Ctx) {
  const p = ctx.auth.principal;
  const user = p.kind === 'user';
  const role = user ? p.role : null;
  const scope = (perm: Permission) => (role ? scopeFor(role, perm) : null);
  const financeRole = role === 'owner' || role === 'admin';
  return {
    role,
    read: ctx.auth.permission === 'billing.read' && ctx.auth.scope === 'all',
    finance: financeRole && scope('billing.read') === 'all' && scope('billing.recordPayment') === 'all',
    voidInvoice: financeRole && scope('billing.voidInvoice') === 'all',
    ledger: financeRole && scope('billing.readLedger') === 'all',
    notes: financeRole && scope('billing.notes') === 'all',
  };
}

const hidden: ActionView = { visible: false, allowed: false };
const show = (allowed: boolean, reason?: string): ActionView => ({ visible: true, allowed, ...(allowed || !reason ? {} : { reason }) });

/** سبب آمن بالعربي: بيتقال للموظف من غير ما يكشف بيانات مالية أو داخلية. */
const REASONS = {
  draftOnly: 'الإجراء ده على المسودة بس.',
  issuedOnly: 'الإجراء ده على الفاتورة الصادرة بس.',
  settled: 'الفاتورة مسددة بالكامل.',
  void: 'الفاتورة ملغاة.',
  noPermission: 'الإجراء مش متاح لحسابك.',
  moneyLinked: 'عليها دفعة أو رصيد مطبّق أو إشعار دائن؛ لازم تتصلح الأول.',
  pendingRequest: 'فيها طلب دفع معلّق لازم يتحسم الأول.',
  noCredit: 'مفيش رصيد متاح للتطبيق على الفاتورة دي.',
  notManaged: 'الفاتورة مش مُدارة من النظام، فالإجراءات المالية مقفولة.',
} as const;

export async function readInvoicePage(ctx: Ctx, id: string) {
  if (!isId(id)) return invalid('invalid invoice id');
  const doc = await invoiceDocument(ctx, id);
  if ('draft' in doc) return { draft: doc.draft, actions: {} as Actions };
  const g = grants(ctx), inv = doc.invoice, status = inv.status;
  const issued = status === 'open' || status === 'partial' || status === 'paid';
  const managed = !!(await ctx.db.prepare(MANAGED_SQL).bind(id).first());
  const pendingRequest = !!(await ctx.db.prepare(PENDING_REQUEST_SQL).bind(id).first());
  const paid = doc.paid_amount, creditApplied = doc.credit_applied, noteReduction = doc.credit_note_reduction, remaining = doc.remaining;
  const noMoney = paid === 0 && creditApplied === 0 && noteReduction === 0;

  const payments = g.finance ? (await ctx.db.prepare(PAYMENTS_SQL).bind(id).all<{ id: string; reference: string | null; paid_at: string; amount: number; currency: string; kind: string; reversed: number }>()).results.map(p => ({ ...p, reversed: p.reversed === 1 })) : null;
  const creditNotes = g.finance ? (await ctx.db.prepare(CREDIT_NOTES_SQL).bind(id).all().then(r => r.results)) : null;
  // الأرصدة: لكل لوت — الرصيد، المحجوز (موافقة استرجاع قائمة لم تُنفّذ ولم تُلغَ)، والمتاح بعده. مفيش جمع بين عملات.
  let balances: { currency: string; balance: number; reserved: number; available: number; max_apply: number | null; lots: Record<string, unknown>[] } | null = null;
  if (g.finance) {
    const lots = (await ctx.db.prepare(LOTS_SQL).bind(inv.family_id, inv.currency).all<{ id: string; source_type: string; source_id: string; currency: string; original_amount: number; balance: number; reserved: number }>()).results;
    const noteIds = lots.filter(l => l.source_type === 'credit_note').map(l => l.source_id);
    const revIds = lots.filter(l => l.source_type === 'payment_reversal').map(l => l.source_id);
    const noteRef = new Map<string, string | null>(noteIds.length ? (await ctx.db.prepare('SELECT id,reference FROM credit_notes WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(noteIds)).all<{ id: string; reference: string | null }>()).results.map(r => [r.id, r.reference]) : []);
    const payRef = new Map<string, string | null>(revIds.length ? (await ctx.db.prepare('SELECT r.id AS reversal_id,p.reference AS reference FROM payment_reversals r LEFT JOIN payments p ON p.id=r.payment_id WHERE r.id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(revIds)).all<{ reversal_id: string; reference: string | null }>()).results.map(r => [r.reversal_id, r.reference]) : []);
    const safe = lots.every(l => Number.isSafeInteger(l.balance) && Number.isSafeInteger(l.reserved) && l.balance >= 0 && l.reserved >= 0 && l.reserved <= l.balance);
    const balance = safe ? lots.reduce((s, l) => s + l.balance, 0) : null;
    const reserved = safe ? lots.reduce((s, l) => s + l.reserved, 0) : null;
    const available = balance !== null && reserved !== null ? balance - reserved : null;
    const maxApply = available !== null && typeof remaining === 'number' && remaining > 0 ? Math.min(available, remaining) : null;
    balances = {
      currency: inv.currency, balance: balance ?? 0, reserved: reserved ?? 0, available: available ?? 0, max_apply: maxApply,
      lots: lots.map(l => ({ id: l.id, source_type: l.source_type, reference: l.source_type === 'credit_note' ? noteRef.get(l.source_id) ?? null : payRef.get(l.source_id) ?? null, original_amount: l.original_amount, balance: l.balance, reserved: l.reserved, available: l.balance - l.reserved })),
    };
    if (!safe) balances = { currency: inv.currency, balance: 0, reserved: 0, available: 0, max_apply: null, lots: [] };
  }

  const actions: Actions = {
    edit_draft: hidden,
    cancel_draft: hidden,
    record_payment: g.finance ? (issued && status !== 'paid' && managed ? show(true) : show(false, status === 'void' ? REASONS.void : status === 'paid' ? REASONS.settled : REASONS.notManaged)) : hidden,
    apply_credit: g.finance ? (issued && status !== 'paid' && managed && (balances?.max_apply ?? 0) > 0 ? show(true) : show(false, status === 'void' ? REASONS.void : status === 'paid' ? REASONS.settled : !managed ? REASONS.notManaged : REASONS.noCredit)) : hidden,
    credit_note: g.finance ? (issued && managed ? show(true) : show(false, status === 'void' ? REASONS.void : REASONS.notManaged)) : hidden,
    return_to_draft: g.voidInvoice ? (issued && status !== 'paid' && managed && noMoney && !pendingRequest ? show(true) : show(false, status === 'void' ? REASONS.void : status === 'paid' ? REASONS.settled : !managed ? REASONS.notManaged : pendingRequest ? REASONS.pendingRequest : REASONS.moneyLinked)) : hidden,
    preview: g.read ? show(true) : hidden,
    note: g.notes ? show(true) : hidden,
    ledger: g.ledger ? show(true) : hidden,
  };
  const notes = g.notes ? (await ctx.db.prepare(INVOICE_NOTES_SQL).bind(id).all<{ id: string; body: string; created_by: string; created_at: string }>()).results : null;
  // الشاتر: أحداث المستند من audit_log (بفلتر الكيان) + الملاحظات الداخلية، لمن عنده قراءة القيد.
  const activity = g.ledger ? (await readInvoiceActivity(ctx, id, 30)).events : null;
  return { ...doc, actions, managed, pending_request: pendingRequest, payments, credit_notes: creditNotes, balances, notes, activity };
}

/** ملاحظة داخلية على الفاتورة: صلاحية billing.notes مستقلة — مش لازم معاها أي صلاحية فلوس. append-only ومسجّلة في audit_log. */
export async function addInvoiceNote(ctx: Ctx, id: string, input: unknown) {
  const g = grants(ctx);
  if (!g.notes) throw new ApiError('forbidden', 'invoice notes require the notes permission');
  if (!isId(id)) return invalid('invalid invoice id');
  const body = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>).body : undefined;
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text || Array.from(text).length > 2000) return invalid('note body must be 1..2000 characters');
  const inv = await ctx.db.prepare('SELECT id FROM invoices WHERE id=?1 AND deleted_at IS NULL').bind(id).first();
  if (!inv) throw new ApiError('not_found', 'invoice not found');
  const noteId = ulid(), at = ctx.now.toISOString();
  ctx.tx.run('INSERT INTO invoice_notes(id,invoice_id,body,created_by,created_at) VALUES(?1,?2,?3,?4,?5)', [noteId, id, text, ctx.tx.actor, at], { entity: 'invoice_notes', entityId: noteId, action: 'create', after: { invoice_id: id } });
  await ctx.tx.commit();
  return { note_id: noteId, created_at: at };
}
