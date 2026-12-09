// Audit view (master plan M25). Owner only: who switched a ledger source, closed or reopened a month (with the reason), or changed an account, and when.
import { ISSUE_LABELS } from './LedgerReports';
import './billing.css';
import { useState } from 'react';
import { api, type Me } from '../../../web/api';
import { VOID_REASONS } from './client';
import { reversalReasonLabel } from './reversal-reasons';
import { SOURCE_LABELS } from './FinanceSettings';
import { TYPES } from './LedgerAccounts';
import { useResource } from '../../../web/useResource';
import { Pager, Result, Table } from './parts';
import { ListView } from '../../../web/list/ListView';
import { canReadLedgerScreen } from './ledger-reports-client';
import { periodMonthText } from '../../../web/format';
import { moneyText } from './money';
import { ScreenContainer, PageHeader } from '../../../web/ui';
import { FormNotices } from '../../../web/form';

export interface AuditEvent { id: string; at: string; actor: string; actor_name: string | null; entity: string; action: string; source_code: string | null; account_code: string | null; reference?: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason?: string | null }
// مقترح دوت (رِلي المنسق 3:01 م، بند 7 — قسم «مقترح صياغة سجل المراجعة»):
// كل سطر يبدأ بالكيان والكود بعد الاسم معزول LTR؛ الانتقالات «من … إلى …»؛ الاسم وقت الحدث من لقطة الحدث فقط —
// لو مش متسجل، الكود مرة واحدة مع «الاسم وقت الحدث غير مسجّل»، مش اسم القاموس الحالي.
const LRI = '\u2066', PDI = '\u2069';
const on = (v: unknown) => (v === 1 || v === true ? 'نشط' : v === 0 || v === false ? 'مقفول' : 'مش محدد'); // مصادر الدفتر: نشط/مقفول — قيمة ناقصة ≠ مقفول (رِلي المنسق 2:41:30 م)
const onAcc = (v: unknown) => (v === 1 || v === true ? 'نشط' : v === 0 || v === false ? 'مش نشط' : 'مش محدد'); // الحسابات: نشط/مش نشط
const eventLabel = (e: AuditEvent): string | null => (typeof e.after?.label === 'string' ? e.after.label : typeof e.before?.label === 'string' ? e.before.label : null);
// اسم الكيان: الاسم العربي بس (قرار المنسق 7:25 م — الكود متاح في audit_log لمن يتبع مشكلة، مش على شاشة المالك).
// لقطة الحدث أولًا؛ لو ناقصة، اسم القاموس العربي للنوع + «الاسم وقت الحدث غير مسجّل»؛ كود خام ممنوع يوصل للمستخدم.
const entityName = (e: AuditEvent, code: string | null, dict?: Record<string, string>): string => {
  const label = eventLabel(e);
  if (label) return label;
  if (code && dict?.[code]) return `${dict[code]}: الاسم وقت الحدث مش مسجّل`;
  return 'الاسم وقت الحدث مش مسجّل';
};
// أحداث الفاتورة (رِلي المنسق 7:13 م): المرجع معزول LTR، والسبب من النص الحر أولًا ثم تسمية الكود العربية — كود خام ممنوع.
// المرجع المعروض (رِلي المنسق 7:22 م): اللي اتسجّل جوه الحدث نفسه أولًا، وبعده الحالي من الجدول، ولو الاتنين غايبين «المرجع وقت الحدث غير مسجّل». ممنوع نشتق رقم من الـ id.
const refOf = (e: AuditEvent): string | null => (typeof e.after?.reference === 'string' && e.after.reference ? e.after.reference : null) ?? (e.reference ? e.reference : null);
const invoiceHead = (e: AuditEvent, kind: string): string => `${kind} ${refOf(e) ? `${LRI}${refOf(e)}${PDI}` : 'المرجع وقت الحدث مش مسجّل'}`;
// حالات الفاتورة بالعربي؛ قيمة ناقصة ≠ حالة معروفة.
// لفظ واحد مع عمود التسوية والفلتر (قرار 7 ديسمبر 2026).
const INVOICE_STATUS: Record<string, string> = { open: 'غير مسددة', partial: 'مسددة جزئيًا', paid: 'مسددة', void: 'ملغاة' };
const statusTransition = (e: AuditEvent): string => {
  const b = typeof e.before?.status === 'string' ? INVOICE_STATUS[e.before.status] ?? null : null;
  const a = typeof e.after?.status === 'string' ? INVOICE_STATUS[e.after.status] ?? null : null;
  if (b && a && b !== a) return ` الحالة اتغيّرت من ${b} إلى ${a}.`;
  if (a) return ` الحالة بعد التغيير: ${a}.`;
  return ' تفاصيل الحالة مش متاحة.';
};
const reasonPart = (e: AuditEvent): string => {
  const t = typeof e.after?.reason_text === 'string' && e.after.reason_text ? e.after.reason_text : null;
  if (t) return ` السبب: ${t}.`;
  const c = typeof e.after?.reason_code === 'string' ? e.after.reason_code : null;
  const label = c ? VOID_REASONS.find((r) => r[0] === c)?.[1] ?? null : null;
  return label ? ` السبب: ${label}.` : '';
};
// نسخة قبل التعديل (قرار المنسق ٩ ديسمبر ٢٠٢٦): الرجوع لمسودة بيفكّ قيد الإصدار، فالسطر لازم يقول القيم اللي كانت
// على المستند قبله — الإجمالي والخصم والفترة — عشان الأثر ما يضيعش من الشاشة. القيم من لقطة الحدث بس.
const preEditPart = (e: AuditEvent): string => {
  const b = e.before ?? {};
  const currency = typeof b.currency === 'string' ? b.currency : null;
  const total = typeof b.total === 'number' ? `الإجمالي قبل التعديل: ${moneyText(b.total, currency)}` : null;
  const discount = typeof b.discount_total === 'number' && b.discount_total > 0 ? `الخصم: ${moneyText(b.discount_total, currency)}` : null;
  const period = typeof b.period_start === 'string' && typeof b.period_end === 'string' ? `الفترة: ${b.period_start} إلى ${b.period_end}` : null;
  const parts = [total, discount, period].filter((x): x is string => !!x);
  return parts.length ? ` ${parts.join(' · ')}.` : '';
};
// نص حدث القبول المشترك للفاتورة والدفعة: البند بلابل عربي (مش كود النظام) والشهر والسبب المكتوب.
const acceptancePart = (e: AuditEvent): string => {
  const issue = typeof e.after?.issue === 'string' ? ISSUE_LABELS[e.after.issue] ?? null : null;
  const month = typeof e.after?.month === 'string' && e.after.month ? e.after.month : null;
  const reason = typeof e.after?.reason === 'string' && e.after.reason ? e.after.reason : null;
  return ` اتقبل فرق المطابقة${issue ? ` (${issue})` : ''}${month ? ` لشهر ${month}` : ''}.${reason ? ` السبب: ${reason}.` : ''}`;
};
export function describeEvent(e: AuditEvent): string {
  if (e.entity === 'invoices') {
    // الست أنواع الظاهرة في السجل (رِلي المنسق 7:23 م): إصدار، إلغاء، رجوع لمسودة، إعادة إصدار، عكس دفعة، إشعار دائن.
    // update/merge بتتخفى من السيرفر (محاسبة داخلية). credit_application لسه مفيهوش صفوف لكن ليه وصف حقيقي لما يظهر.
    const head = invoiceHead(e, 'فاتورة');
    if (e.action === 'void') return `${head}: اتلغت.${reasonPart(e)}`;
    if (e.action === 'return_to_draft') return `${head}: رجعت لمسودة (قيد الإصدار اتفكّ).${reasonPart(e)}${preEditPart(e)}`;
    // قرار ٩ ديسمبر ٢٠٢٦: الرجوع لمسودة بيرجّع نفس المستند بنفس الرقم (زي أودو) — مش مسودة بديلة برقم جديد.
    if (e.action === 'reissue') return `${head}: اتفتحت مسودة تعديل بنفس رقم الفاتورة، والأصل محفوظ بقيمه قبل التعديل.${reasonPart(e)}`;
    if (e.action === 'create') return `${head}: اتصدرت.`;
    if (e.action === 'payment_reversal') return `${head}: اتعكست دفعة.${statusTransition(e)}`;
    if (e.action === 'credit_note') return `${head}: اتعمل إشعار دائن.${statusTransition(e)}`;
    if (e.action === 'credit_application') return `${head}: اتطبّق عليها رصيد دائن.${statusTransition(e)}`;
    // «تمت المراجعة» (أحمد 5 ديسمبر، المجموعة 2).
    if (e.action === 'review') return `${head}: اتراجعت.`;
    // قرار أحمد 7 ديسمبر 2026: القبول بيتكتب حدث على المستند نفسه — وصفه هنا عشان مايطلعش «غير موصوف».
    if (e.action === 'reconciliation_accept') return `${head}:${acceptancePart(e)}`;
    return `${head}: حصل تغيير. التفاصيل مش متاحة.`;
  }
  // P10-تكملة (QA المرحلة 2): الدفعات وتخصيصها وتطبيق الرصيد بقت تظهر في السجل بوصف عربي كامل.
  if (e.entity === 'payments') {
    const ref = typeof e.after?.reference === 'string' && e.after.reference ? e.after.reference : null;
    const head = `دفعة${ref ? ` ${LRI}${ref}${PDI}` : ' — المرجع وقت الحدث غير مسجّل'}`;
    const amt = typeof e.after?.amount === 'number' ? ` المبلغ: ${moneyText(e.after.amount, e.after.currency)}.` : '';
    if (e.action === 'create') return `${head}: اتسجلت.${amt}`;
    if (e.action === 'reverse') return `${head}: اتعكست.${amt}`;
    if (e.action === 'reconciliation_accept') return `${head}:${acceptancePart(e)}${amt}`;
    if (e.action === 'pay') return `${head}: اتأكد تحصيلها.${amt}`;
    if (e.action === 'revise') return `${head}: اتعدلت.${amt}`;
    if (e.action === 'post') return `${head}: اترحّلت على الدفاتر.${amt}`;
    if (e.action === 'confirm') return `${head}: اتأكدت.${amt}`;
    if (e.action === 'merge') return `${head}: اتدفعت مع سجل أسرة تانية بعد الدمج.${amt}`;
    return `${head}: حصل تغيير. التفاصيل مش متاحة.`;
  }
  if (e.entity === 'payment_allocations') {
    const amt = typeof e.after?.amount === 'number' ? ` المبلغ: ${moneyText(e.after.amount, e.after.currency)}.` : '';
    if (e.action === 'create') return `تخصيص دفعة على فاتورة: اتسجل.${amt}`;
    return `تخصيص دفعة على فاتورة: اتشال.${amt}`;
  }
  // QA المحاسب (7 ديسمبر 2026): عكس الدفعة بقى ظاهر في السجل بوصف عربي كامل (النوع، المبلغ، وكود السبب).
  // السبب المكتوب بيد المستخدم (reversal_reason) مش بيتنسخ في عمود السبب عن قصد (src/worker/audit-reason.ts)،
  // فالوصف بيترجم كود السبب بس — ومش بيقول «سبب تاني» لما الكود مش معروف.
  if (e.entity === 'payment_reversals') {
    const amt = typeof e.after?.amount === 'number' ? ` المبلغ: ${moneyText(e.after.amount, e.after.currency)}.` : '';
    const mode = e.after?.mode === 'to_credit' ? 'تحويل المبلغ لرصيد للأسرة' : e.after?.mode === 'cash_correction' ? 'تصحيح نقدي (الدفعة متحسبش خالص)' : null;
    const code = typeof e.after?.reason_code === 'string' ? reversalReasonLabel(e.after.reason_code) : null;
    const why = code ? ` السبب: ${code}.` : '';
    if (e.action === 'create') return `عكس دفعة${mode ? `، ${mode}` : ''}: اتسجل.${amt}${why}`;
    const state = typeof e.after?.status === 'string' ? e.after.status : null;
    return `عكس دفعة: حالة الطلب اتغيّرت${state ? ` إلى ${state}` : ''}.${amt}`;
  }
  if (e.entity === 'credit_applications') {
    const amt = typeof e.after?.amount === 'number' ? ` المبلغ: ${moneyText(e.after.amount, e.after.currency)}.` : '';
    // عيب ميوس 7 ديسمبر 2026: «apply» كان بيطلع «تغيير في الحسابات» — ده تطبيق رصيد على فاتورة، مش تعديل إعدادات.
    if (e.action === 'apply') return `تطبيق رصيد دائن: اتسجل تطبيق بمبلغ${amt ? amt.replace(' المبلغ:', '') : ' مش متاح'}${typeof e.after?.invoice_reference === 'string' && e.after.invoice_reference ? ` على الفاتورة ${LRI}${e.after.invoice_reference}${PDI}` : ''}.`;
    if (e.action === 'create') return `تطبيق رصيد دائن على فاتورة: اتسجل.${amt}`;
    const state = typeof e.after?.status === 'string' ? e.after.status : null;
    return `تطبيق رصيد دائن: حالة الطلب اتغيّرت${state ? ` إلى ${state}` : ''}.${amt}`;
  }
  // P10-تكملة (QA المرحلة 2): إنشاء وتأكيد الإشعار الدائن كانوا ناقصين من السجل.
  if (e.entity === 'credit_notes') {
    const amt = typeof e.after?.amount === 'number' ? ` المبلغ: ${moneyText(e.after.amount, e.after.currency)}.` : '';
    if (e.action === 'create') return `إشعار دائن: اتحفظ كمسودة.${amt}`;
    if (e.action === 'confirm') return `إشعار دائن: اتأكد واتطبق على الفاتورة.${amt}`;
    if (e.action === 'cancel') return `إشعار دائن: اتلغى.${amt}`;
    return `إشعار دائن: حصل تغيير.${amt}`;
  }
  if (e.entity === 'credit_note_history') {
    const amt = typeof e.after?.credit_amount === 'number' && e.after.currency ? ` المبلغ: ${moneyText(e.after.credit_amount, e.after.currency)}.` : '';
    if (e.action === 'draft') return 'إشعار دائن: اتحفظ كمسودة.';
    if (e.action === 'confirmed') return `إشعار دائن: اتأكد واتطبق على الفاتورة.${amt}`;
    if (e.action === 'cancelled') return 'إشعار دائن: اتلغى.';
    const state = typeof e.after?.status === 'string' ? e.after.status : null;
    return `إشعار دائن: حالة السجل اتغيّرت${state ? ` إلى ${state}` : ''}.${amt}`;
  }
  if (e.entity === 'invoice_drafts') {
    // P10: حفظ المسودة كان مش ظاهر في السجل خالص (الكيان ماكانش في قايمة المسموح).
    if (e.action === 'create') return 'مسودة فاتورة: اتحفظت.';
    // ٢٥ من ٢٠٠ حدث على الستيدج: إلغاء مسودة — كان بيطلع «حدث غير موصوف».
    if (e.action === 'delete') return `مسودة فاتورة: اتلغت.${typeof e.before?.total === 'number' ? ` الإجمالي كان ${moneyText(e.before.total, typeof e.before.currency === 'string' ? e.before.currency : 'EGP')}.` : ''}`;
    if (e.action === 'merge') return 'مسودة فاتورة: اتدفعت مع سجل أسرة تانية بعد الدمج.';
    if (e.action === 'anonymize') return 'مسودة فاتورة: اتمسحت منها البيانات الشخصية.';
    if (e.action === 'requeue') return 'مسودة فاتورة: رجعت لقائمة المراجعة من تاني.';
    return 'مسودة فاتورة: حصل تغيير. التفاصيل مش متاحة.';
  }
  if (e.entity === 'invoice_draft_history') {
    if (e.action === 'cancelled') return 'مسودة فاتورة: اتلغت.';
    if (e.action === 'superseded') return 'مسودة فاتورة: اتبدلت بنسخة أحدث.';
    if (e.action === 'returned') return 'مسودة فاتورة: رجعت مسودة بعد المراجعة.';
    if (e.action === 'confirmed') return 'مسودة فاتورة: اتأكدت واتصدرت.';
    if (e.action === 'voided') return 'مسودة فاتورة: اتلغت بعد الإصدار.';
    if (e.action === 'observe') return 'مسودة فاتورة: اتسجلت عليها ملاحظة مراجعة.';
    if (e.action === 'configure') return 'مسودة فاتورة: اتغيّر إعداد حد الخصم للمراجعة.';
    return 'مسودة فاتورة: حصل تغيير. التفاصيل مش متاحة.';
  }
  if (e.entity === 'financial_source_types') {
    const head = `مصدر ${entityName(e, e.source_code, SOURCE_LABELS)}`;
    if (e.action === 'create') return `${head}: اتسجّل كمصدر ${on(e.after?.active)}.`;
    const b = on(e.before?.active), a = on(e.after?.active);
    if (b !== 'مش محدد' && a !== 'مش محدد') return `${head}: الحالة اتغيّرت من ${b} إلى ${a}.`;
    if (a !== 'مش محدد') return `${head}: الحالة بعد التغيير: ${a}. الحالة السابقة مش متاحة.`;
    return `${head}: الحالة اتغيّرت. تفاصيل الحالة مش متاحة.`;
  }
  if (e.entity === 'period_lock_actions') {
    const m = periodMonthText(String(e.after?.period ?? e.before?.period ?? ''));
    const why = typeof e.reason === 'string' && e.reason ? e.reason : typeof e.after?.reason === 'string' ? e.after.reason : null;
    const reason = why ? ` السبب: ${why}.` : '';
    return e.action === 'close' ? `اتقفل شهر ${m} للترحيل.${reason}` : `اتفتح شهر ${m} للترحيل من جديد.${reason}`;
  }
  if (e.entity === 'entity_messages') {
    // حذف تعليق/ملاحظة من الشاتر: قبل/بعد بيتقالوا بالعربي، ومحتوى التعليق نفسه هو اللي بيفرق.
    const kind = e.before?.kind === 'note' ? 'ملاحظة داخلية' : e.before?.kind === 'system' ? 'سطر نظام' : 'تعليق';
    const body = typeof e.before?.body === 'string' && e.before.body ? ` النص: «${e.before.body}».` : '';
    const author = typeof e.before?.created_by === 'string' && e.before.created_by.startsWith('user:') ? ' كاتبه موظف.' : '';
    if (e.action === 'delete') return `${kind} اتشالت من سجل التغييرات والملاحظات.${body}${author}`;
    return `${kind}: حصل تغيير. التفاصيل مش متاحة.`;
  }
  if (e.entity === 'ledger_accounts') {
    if (e.action === 'create') {
      const type = typeof e.after?.account_type === 'string' ? (TYPES[e.after.account_type] ?? 'مش محدد') : 'مش محدد';
      const cash = e.after?.is_cash_type === 1 || e.after?.is_cash_type === true ? '، نقدي' : ''; // «نقدي» بس لو العلامة نفسها محفوظة
      return `حساب ${entityName(e, e.account_code)}: اتضاف كحساب ${type}${cash}، حالته ${onAcc(e.after?.active)}.`;
    }
    const beforeLabel = typeof e.before?.label === 'string' ? e.before.label : null;
    const afterLabel = typeof e.after?.label === 'string' ? e.after.label : null;
    const head = `حساب ${beforeLabel !== null ? beforeLabel : entityName(e, e.account_code)}`;
    const b = onAcc(e.before?.active), a = onAcc(e.after?.active);
    const statePart = b !== 'مش محدد' && a !== 'مش محدد' && b !== a ? ` الحالة اتغيّرت من ${b} إلى ${a}.` : '';
    if (beforeLabel !== null && afterLabel !== null && beforeLabel !== afterLabel) return `${head}: الاسم اتغيّر من «${beforeLabel}» إلى «${afterLabel}».${statePart}`;
    if (statePart) return `${head}:${statePart}`;
    return `${head}: اتطبق عليه تعديل الإعدادات.`;
  }
  // قرار أحمد 7 ديسمبر 2026: صفوف كيان القبول كانت بتطلع «تغيير في الحسابات» رغم إن الـAPI بيرجّع
  // السبب بالنص الصح. الصف بيقول اللي حصل والسبب الجديد (القديم تاريخه في السجل، مش بيتعرض).
  if (e.entity === 'ledger_reconciliation_acceptances' || e.entity === 'ledger_reconciliation_acceptance_codes') {
    const newReason = typeof e.after?.new_reason === 'string' && e.after.new_reason ? e.after.new_reason : null;
    const issue = typeof e.after?.issue === 'string' ? ISSUE_LABELS[e.after.issue] ?? null : null;
    if (e.action === 'reason_correction') return `قبول بند مطابقة${issue ? ` (${issue})` : ''}: السبب اتصحّح.${newReason ? ` السبب الجديد: ${newReason}` : ''}`;
    if (e.action === 'create') return `قبول بند مطابقة${issue ? ` (${issue})` : ''}: اتسجل.`;
    return `قبول بند مطابقة: حصل تغيير.${newReason ? ` السبب: ${newReason}` : ''}`;
  }
  return 'تغيير في الحسابات';
}
const when = (iso: string) => new Date(iso).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo' });
// عمود «مين» (قرار المنسق 7:26 م): الاسم لو موجود؛ فاعل النظام «النظام»؛ مستخدم بلا اسم (اتمسح أو اتخفى) «مستخدم غير معروف». معرّف خام ممنوع — موجود في audit_log لمن يتبع.
export const actorDisplayName = (e: AuditEvent): string => e.actor_name ?? (e.actor.startsWith('user:') ? 'مستخدم مش معروف' : 'النظام');
export function LedgerAudit({ me }: { me: Me }) {
  if (!canReadLedgerScreen(me)) return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  const [cursors, setCursors] = useState<string[]>([]), after = cursors.length ? cursors[cursors.length - 1]! : null;
  const { resource, reload } = useResource(['ledger-audit', me.user.id, after ?? ''].join(':'), (s) => api<{ events: AuditEvent[]; next_cursor: string | null }>('GET', '/billing/ledger/audit?limit=50' + (after ? '&after=' + encodeURIComponent(after) : ''), undefined, s));
  return <ScreenContainer className="billing-screen" width="reading">
    <PageHeader><p className="billing-intro">مين غيّر إيه وإمتى: تشغيل وإيقاف مصادر الدفتر، وقفل وفتح الشهر بالسبب، وتعديل الحسابات. للقراءة بس: المالك والمحاسب.</p></PageHeader>
    <section aria-label="السجل">
      <Result resource={resource} reload={reload}>{(r) => <>
        {r.events.length === 0 ? <FormNotices items={[{ key: 'empty', tone: 'neutral', role: 'status', content: 'مفيش تغييرات مسجلة.' }]} /> : <ListView label="سجل المراجعة" rows={r.events} rowKey={e=>e.id} tableLayout="plain" tableAdapter={Table} columns={[
          {key:'at',label:'الوقت (القاهرة)',headerScope:'col',render:e=><>{when(e.at)}</>},
          {key:'actor',label:'مين',headerScope:'col',render:e=><>{actorDisplayName(e)}</>},
          {key:'event',label:'إيه اللي حصل',headerScope:'col',render:e=><>{describeEvent(e)}</>}
        ]}/>}
        <Pager count={cursors.length} next={r.next_cursor} onBack={() => setCursors(cursors.slice(0, -1))} onNext={(c) => setCursors([...cursors, c])}/>
      </>}</Result>
    </section>
  </ScreenContainer>;
}
