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
import { ActionButton, DateField, ErrorState, FilterBar, LOCAL_ACTION, PageHeader, RefreshButton, ScreenContainer, useToolbar } from '../../../web/ui';
import { FormNotices } from '../../../web/form';
import { filterFacets, FilterSelect, type ActiveFilter } from '../../../web/control-panel/FilterControls';
import { SearchInput, useDebouncedValue } from '../../../web/search';

export interface AuditEvent { id: string; at: string; actor: string; actor_name: string | null; entity: string; action: string; source_code: string | null; account_code: string | null; reference?: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason?: string | null }
// مقترح دوت (رِلي المنسق 3:01 م، بند 7 — قسم «مقترح صياغة سجل المراجعة»):
// كل سطر يبدأ بالكيان والكود بعد الاسم معزول LTR؛ الانتقالات «من … إلى …»؛ الاسم وقت الحدث من لقطة الحدث فقط —
// لو مش متسجل، الكود مرة واحدة مع «الاسم وقت الحدث غير مسجّل»، مش اسم القاموس الحالي.
const LRI = '\u2066', PDI = '\u2069';
// القيمة نفسها هي المنطق، والنص مجرد عرض (٩ ديسمبر ٢٠٢٦): المقارنة على `null` مش على اللي مكتوب على الشاشة.
const UNKNOWN_STATE = 'مش محدد';
const sourceState = (v: unknown): 'on' | 'off' | null => (v === 1 || v === true ? 'on' : v === 0 || v === false ? 'off' : null);
const accountState = (v: unknown): 'on' | 'off' | null => (v === 1 || v === true ? 'on' : v === 0 || v === false ? 'off' : null);
const on = (v: unknown) => { const s = sourceState(v); return s === null ? UNKNOWN_STATE : s === 'on' ? 'نشط' : 'مقفول'; }; // مصادر الدفتر: نشط/مقفول — قيمة ناقصة ≠ مقفول (رِلي المنسق 2:41:30 م)
const onAcc = (v: unknown) => { const s = accountState(v); return s === null ? UNKNOWN_STATE : s === 'on' ? 'نشط' : 'مش نشط'; }; // الحسابات: نشط/مش نشط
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
    if (e.action === 'return_to_draft') return `${head}: رجعت لمسودة.${reasonPart(e)}`;
    // قرار محاسبي 4 Dec 2026: البديلة بقت تاخد رقم جديد، والأصل بيفضل برقمه كمرجع للنسخة الملغاة.
    if (e.action === 'reissue') return `${head}: اتعملت مسودة بديلة برقم جديد، والأصل محفوظ برقمه كمرجع للنسخة الملغاة.${reasonPart(e)}`;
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
    const bs = sourceState(e.before?.active), as = sourceState(e.after?.active);
    if (bs !== null && as !== null) return `${head}: الحالة اتغيّرت من ${on(e.before?.active)} إلى ${on(e.after?.active)}.`;
    if (as !== null) return `${head}: الحالة بعد التغيير: ${on(e.after?.active)}. الحالة السابقة مش متاحة.`;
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
    const bs = accountState(e.before?.active), as = accountState(e.after?.active);
    const statePart = bs !== null && as !== null && bs !== as ? ` الحالة اتغيّرت من ${onAcc(e.before?.active)} إلى ${onAcc(e.after?.active)}.` : '';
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
/** نوع الحدث بالعربي لفلتر «نوع الحدث» (٩ ديسمبر ٢٠٢٦) — نفس أسماء الوصف في `describeEvent`. */
export const ENTITY_LABELS: Record<string, string> = {
  financial_source_types: 'مصادر دفتر الحسابات', period_lock_actions: 'قفل وفتح الشهر', ledger_accounts: 'دليل الحسابات',
  invoices: 'الفواتير', invoice_notes: 'ملاحظات الفواتير', invoice_drafts: 'مسودات الفواتير', invoice_draft_history: 'مراجعة المسودات',
  payments: 'الدفعات', payment_allocations: 'تخصيص الدفعات', payment_reversals: 'عكس الدفعات',
  credit_applications: 'تطبيق الرصيد', credit_notes: 'الإشعارات الدائنة', credit_note_history: 'تأكيد الإشعارات الدائنة',
  entity_messages: 'التعليقات والملاحظات', ledger_reconciliation_acceptances: 'قبول بنود المطابقة', ledger_reconciliation_acceptance_codes: 'تصحيح أسباب المطابقة',
};
const ENTITY_OPTIONS = Object.entries(ENTITY_LABELS).map(([value, label]) => ({ value, label }));
export interface AuditFilters { after: string | null; search: string; entity: string; actor: string; from: string; to: string }
/** عنوان طلب السجل — دالة واحدة عشان الشاشة والتست يتفقوا على نفس الشكل بالحرف. */
export function auditPath(f: AuditFilters, limit = 50): string {
  const q = new URLSearchParams({ limit: String(limit) });
  if (f.after) q.set('after', f.after);
  if (f.search) q.set('q', f.search);
  if (f.entity) q.set('entity', f.entity);
  if (f.actor) q.set('actor', f.actor);
  if (f.from) q.set('from', f.from);
  if (f.to) q.set('to', f.to);
  return '/billing/ledger/audit?' + q.toString();
}
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
/** سجل المراجعة (M25) — ٩ ديسمبر ٢٠٢٦ (عيب QA R-49): كان بيتقرأ بالعين: مفيش مستخدم ولا نوع حدث ولا فترة ولا بحث.
 *  الفلترة والبحث على السيرفر (نفس المسار)، والقايمة والعدّ بيتقاسوا على نفس الشرط. */
export function LedgerAudit({ me }: { me: Me }) {
  if (!canReadLedgerScreen(me)) return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  const [search, setSearch] = useState(''), [entity, setEntity] = useState(''), [actor, setActor] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [cursors, setCursors] = useState<string[]>([]), after = cursors.length ? cursors[cursors.length - 1]! : null;
  const settled = useDebouncedValue(search.trim());
  // تواريخ غير صحيحة أو مقلوبة = استعلام متوقف ورسالة، مش طلب بيرجع 400 من السيرفر (نفس قايمة المدفوعات).
  const badRange = (!!from && !isDay(from)) || (!!to && !isDay(to)) || (!!from && !!to && from > to);
  const filters = { after, search: settled, entity, actor, from, to };
  const key = JSON.stringify(['ledger-audit', me.user.id, after, settled, entity, actor, from, to]);
  const { resource, reload } = useResource<{ events: AuditEvent[]; next_cursor: string | null; total?: number }>(badRange ? null : key, (s) => api('GET', auditPath(filters), undefined, s));
  // قايمة المنفّذين للفلتر: أسماء من قاموس المستخدمين، مش معرّفات خام. فشلها مايقفلش السجل — الفلتر يبقى «الكل» بس.
  const people = useResource('ledger-audit-actors:' + me.user.id, (s) => api<{ actors: { value: string; name: string | null; count: number }[] }>('GET', '/billing/ledger/audit/actors', undefined, s));
  // الرد المشوّه مايكسرش الشاشة: قاموس المنفّذين غيابُه = فلتر «الكل» بس، والسجل نفسه بيفضل يقرا.
  const actorRows = people.resource.status === 'ready' && Array.isArray(people.resource.data?.actors) ? people.resource.data.actors : [];
  const actorOptions = actorRows.map(a => ({ value: a.value, label: a.name ?? (a.value === 'system' ? 'النظام' : 'مستخدم مش معروف') }));
  const reset = () => setCursors([]);
  const changeSearch = (v: string) => { setSearch(v.slice(0, 60)); reset(); };
  const hasFilters = !!(search || entity || actor || from || to);
  const clearFilters = () => { setSearch(''); setEntity(''); setActor(''); setFrom(''); setTo(''); reset(); };
  const active: ActiveFilter[] = [
    { id: 'actor', label: 'المستخدم', value: actor, display: actorOptions.find(o => o.value === actor)?.label, onRemove: () => { setActor(''); reset(); } },
    { id: 'entity', label: 'نوع الحدث', value: entity, display: ENTITY_LABELS[entity], onRemove: () => { setEntity(''); reset(); } },
    { id: 'from', label: 'من تاريخ', value: from, onRemove: () => { setFrom(''); reset(); } },
    { id: 'to', label: 'إلى تاريخ', value: to, onRemove: () => { setTo(''); reset(); } },
  ];
  const filterFields = <>
    <FilterSelect label="المستخدم" value={actor} allLabel="الكل" options={actorOptions} onChange={v => { setActor(v); reset(); }} />
    <FilterSelect label="نوع الحدث" value={entity} allLabel="الكل" options={ENTITY_OPTIONS} onChange={v => { setEntity(v); reset(); }} />
    <DateField label="من تاريخ" value={from} max={to || undefined} onChange={v => { setFrom(v); reset(); }} />
    <DateField label="إلى تاريخ" value={to} min={from || undefined} onChange={v => { setTo(v); reset(); }} />
    {hasFilters && <ActionButton action={LOCAL_ACTION} tone="utility" label="مسح الفلاتر" onClick={clearFilters} />}
  </>;
  const inPanel = useToolbar({
    actions: <RefreshButton onClick={reload} />,
    search: { label: 'بحث في السجل', value: search, onChange: changeSearch, placeholder: 'رقم الفاتورة أو اسم المستخدم أو السبب' },
    filters: <>{filterFields}</>,
    facets: filterFacets(active),
  }, key + JSON.stringify([hasFilters, actorOptions.length]));
  return <ScreenContainer className="billing-screen" width="reading">
    <PageHeader><p className="billing-intro">مين غيّر إيه وإمتى: تشغيل وإيقاف مصادر الدفتر، وقفل وفتح الشهر بالسبب، وتعديل الحسابات. للقراءة بس: المالك والمحاسب.</p></PageHeader>
    {!inPanel && <div className="billing-filters"><SearchInput label="بحث في السجل" value={search} onChange={changeSearch} placeholder="رقم الفاتورة أو اسم المستخدم أو السبب" /><FilterBar>{filterFields}</FilterBar></div>}
    <section aria-label="السجل">
      {badRange && <ErrorState code="field_invalid_format" detail="فلتر التاريخ: «من تاريخ» لازم يبقى قبله أو نفس «إلى تاريخ»، والتاريخ بالشكل YYYY-MM-DD." />}
      <Result resource={resource} reload={reload}>{(r) => <>
        {typeof r.total === 'number' && <p className="billing-table-note">عدد الأحداث المطابقة: {r.total.toLocaleString('en-US')}</p>}
        {r.events.length === 0 ? <FormNotices items={[{ key: 'empty', tone: 'neutral', role: 'status', content: hasFilters ? 'مفيش أحداث مطابقة للفلاتر. غيّر الفلاتر أو امسحها.' : 'مفيش تغييرات مسجلة.' }]} /> : <ListView label="سجل المراجعة" rows={r.events} rowKey={e=>e.id} tableLayout="plain" tableAdapter={Table} columns={[
          {key:'at',label:'الوقت (القاهرة)',headerScope:'col',render:e=><>{when(e.at)}</>},
          {key:'actor',label:'مين',headerScope:'col',render:e=><>{actorDisplayName(e)}</>},
          {key:'event',label:'إيه اللي حصل',headerScope:'col',render:e=><>{describeEvent(e)}</>}
        ]}/>}
        <Pager count={cursors.length} next={r.next_cursor} onBack={() => setCursors(cursors.slice(0, -1))} onNext={(c) => setCursors([...cursors, c])}/>
      </>}</Result>
    </section>
  </ScreenContainer>;
}
