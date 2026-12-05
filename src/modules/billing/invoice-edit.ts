// تعديل الفاتورة (طلب 5 ديسمبر 2026): مسار واحد لتعديل الحقول الآمنة بس —
// الملاحظة الداخلية، الشروط والأحكام، والمرجع. أي حقل تاني بيترفض بنفس عقد field_unknown الموجود.
// تاريخ الفاتورة: مسموح على فاتورة لسه ما اترحلتش، ومقفول بعد الترحيل — الرفض هنا برسالة عربية واضحة،
// والتريجر billing_invoice_date_immutable (migrations/0161) يفضل طبقة تانية تحت المسار مش الأساس.
// الصلاحية: billing.notes — نفس صلاحية كتابة بيانات الفاتورة، من غير أي صلاحية فلوس معاها.
import { ApiError } from '../../contracts/api';
import { scopeFor } from '../../contracts/permissions';
import { isIsoDate } from '../../shared/time';
import type { Ctx } from './service';
import { conflict, invalid, isId } from './validation';

/** الحقول المسموحة في المسار ده بس. */
const SAFE_FIELDS = ['internal_note', 'terms', 'reference', 'invoice_date'] as const;
const NOTE_MAX = 2000, TERMS_MAX = 4000, REFERENCE_MAX = 64;
/** «مُرحّلة» = فيه قيد إصدار مُرحّل للفاتورة — نفس تعريف الحارس في 0161. */
const POSTED_SQL = "SELECT 1 FROM journal_entries WHERE source_type='invoice' AND source_id=?1 AND posting_kind='issue' AND status='posted' LIMIT 1";
const LOCKED_MESSAGE = 'تاريخ الفاتورة مقفول بعد الترحيل، ومينفعش يتعدّل من هنا.';

interface InvoiceRow {
  id: string; reference: string | null; journal: string; internal_note: string | null;
  terms: string | null; invoice_date: string | null;
}

/**
 * اللي عنده صلاحية تعديل بيانات الفاتورة بس (billing.notes) — المحاسب والمالك والإدارة، من غير صلاحية فلوس.
 * ملاحظة للمستقبل (قرار المنسق 5 ديسمبر 2026): `billing.notes` مرشحة تبقى صلاحية مستقلة `billing.editInvoice`
 * لما شاشة الصلاحيات تتبني بحصرها الكامل — دلوقتي مفيش صلاحية جديدة عشان الشغل ما يتعملش مرتين.
 */
function canEdit(ctx: Ctx): boolean {
  const p = ctx.auth.principal;
  // الدور الفعلي: COALESCE(role_key, role) (migration 0156) — عمود role القديم مش مصدر الحقيقة لوحده.
  return p.kind === 'user' && scopeFor(p.role, 'billing.notes') === 'all';
}

/** نص حر: null أو فاضي = مسح القيمة. الطول بالحروف مش بالبايت عشان العربي. */
function freeText(value: unknown, field: string, max: number): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') return invalid(field + ' must be a string', 'field_invalid_format', field);
  const text = value.trim();
  if (text === '') return null;
  if (Array.from(text).length > max) return invalid(field + ' must be at most ' + max + ' characters', 'field_too_long', field);
  return text;
}

/** المرجع: مطلوب ومش بيتفرّغ — هو اللي بيميز الفاتورة في كل الشاشات. */
function referenceText(value: unknown): string {
  if (typeof value !== 'string') return invalid('reference must be a string', 'field_invalid_format', 'reference');
  const text = value.trim();
  if (text === '') return invalid('reference is required', 'field_required', 'reference');
  if (Array.from(text).length > REFERENCE_MAX) return invalid('reference must be at most ' + REFERENCE_MAX + ' characters', 'field_too_long', 'reference');
  if (/[\u0000-\u001f\u007f]/.test(text)) return invalid('reference must be a single line', 'field_invalid_format', 'reference');
  return text;
}

function dateText(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !isIsoDate(text)) return invalid('invoice_date must be a calendar date (YYYY-MM-DD)', 'field_invalid_format', 'invoice_date');
  return text;
}

const pick = (inv: InvoiceRow) => ({ reference: inv.reference, internal_note: inv.internal_note, terms: inv.terms, invoice_date: inv.invoice_date });

export async function editInvoice(ctx: Ctx, id: string, input: unknown) {
  if (!canEdit(ctx)) throw new ApiError('forbidden', 'invoice edit requires the billing notes permission', 'not_permitted');
  if (!isId(id)) return invalid('invalid invoice id');
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid('invalid invoice fields', 'field_unknown');
  const body = input as Record<string, unknown>;
  const keys = Object.keys(body);
  if (keys.length === 0 || keys.some((k) => !(SAFE_FIELDS as readonly string[]).includes(k))) return invalid('invalid invoice fields', 'field_unknown');

  const inv = await ctx.db.prepare('SELECT id,reference,journal,internal_note,terms,invoice_date FROM invoices WHERE id=?1 AND deleted_at IS NULL').bind(id).first<InvoiceRow>();
  if (!inv) throw new ApiError('not_found', 'invoice not found');

  const next: { internal_note?: string | null; terms?: string | null; reference?: string; invoice_date?: string } = {};
  if ('internal_note' in body) next.internal_note = freeText(body.internal_note, 'internal_note', NOTE_MAX);
  if ('terms' in body) next.terms = freeText(body.terms, 'terms', TERMS_MAX);
  if ('reference' in body) next.reference = referenceText(body.reference);
  if ('invoice_date' in body) next.invoice_date = dateText(body.invoice_date);

  // تاريخ الفاتورة: التغيير بس هو اللي بيتقفل بعد الترحيل. نفس التاريخ مش تعديل، فبيعدي.
  if (next.invoice_date !== undefined && next.invoice_date !== inv.invoice_date) {
    if (await ctx.db.prepare(POSTED_SQL).bind(id).first()) throw new ApiError('conflict', LOCKED_MESSAGE, 'invalid_state', 'invoice_date');
  }
  // المرجع فريد داخل اليومية (uq_invoices_journal_reference) — بنقول للمستخدم إنه مستخدم بدل خطأ قاعدة بيانات.
  if (next.reference !== undefined && next.reference !== inv.reference) {
    const clash = await ctx.db.prepare("SELECT 1 FROM invoices WHERE journal=?1 AND reference=?2 AND status<>'void' AND deleted_at IS NULL AND id<>?3 LIMIT 1").bind(inv.journal, next.reference, id).first();
    if (clash) return conflict('reference already used', 'duplicate_record', 'reference');
  }

  const columns: string[] = [], params: unknown[] = [], changed: string[] = [];
  for (const [field, value] of Object.entries(next)) {
    const before = inv[field as keyof InvoiceRow] ?? null;
    if (before === value) continue;
    columns.push(field + '=?'); params.push(value); changed.push(field);
  }
  if (changed.length === 0) return { invoice_id: id, changed: [], ...pick(inv) };

  const at = ctx.now.toISOString();
  params.push(at, id);
  const before = pick(inv), after: Record<string, unknown> = { ...before };
  for (const field of changed) after[field] = next[field as keyof typeof next];
  ctx.tx.run(
    'UPDATE invoices SET ' + columns.join(',') + ',updated_at=? WHERE id=? AND deleted_at IS NULL',
    params,
    // action 'edit' مش 'update': سجل الفاتورة بيستبعد صفوف التحديث الفنية، والتعديل ده حدث مستند بيتعرض في الشاتر.
    { entity: 'invoices', entityId: id, action: 'edit', before, after },
  );
  await ctx.tx.commit();
  return { invoice_id: id, changed, ...after, updated_at: at };
}

