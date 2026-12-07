// تسميات وتنسيق قيم سجل المراجعة في الساتر — المصدر الوحيد.
// أي حقل بيتعرض في فرق «من X إلى Y» اسمه العربي من هنا، وأي قيمة (فلوس/تاريخ/نعم-لا/حالة) بتتنسق هنا،
// فمافيش شاشة بتكتب اسم حقل أو تنسّق قيمة بنفسها (قاعدة أحمد: مكوّن مشترك واحد لكل الشاشات).
import { CAIRO_TZ } from './time';

/** اسم الحقل بالعربي. الحقل الغريب بيرجع اسمه التقني بدل ما يختفي — التغيير مايتخباش. */
export const FIELD_LABELS: Readonly<Record<string, string>> = {
  // مشترك
  status: 'الحالة', kind: 'النوع', version: 'الإصدار', active: 'نشط', reference: 'الرقم',
  created_at: 'تاريخ الإنشاء', updated_at: 'آخر تحديث', deleted_at: 'تاريخ الحذف',
  reason: 'السبب', reason_code: 'كود السبب', reason_text: 'سبب الإجراء', note: 'ملاحظة', notes: 'ملاحظات',
  body: 'النص', value: 'القيمة', key: 'الإعداد', setting_key: 'الإعداد', label: 'الاسم',
  name: 'الاسم', parent_name: 'اسم ولي الأمر', email: 'الإيميل', phone_e164: 'رقم الموبايل',
  role: 'الدور', totp_enabled: 'المصادقة الثنائية', last_login_at: 'آخر دخول',
  country: 'الدولة', state_city: 'المدينة/الولاية', language: 'اللغة', gender: 'النوع',
  // فلوس
  currency: 'العملة', amount: 'المبلغ', subtotal: 'المجموع قبل الخصم', discount_total: 'إجمالي الخصم',
  discount_amount: 'الخصم', total: 'الإجمالي', credit_amount: 'مبلغ الرصيد', debt_reduction: 'تخفيض المدينونية',
  paid_amount: 'المدفوع', balance: 'الرصيد', difference: 'الفرق', ledger_balance: 'رصيد الدفاتر',
  statement_balance: 'رصيد الكشف', allocated: 'المخصص', remaining: 'المتبقي',
  // تواريخ
  period_start: 'بداية الفترة', period_end: 'نهاية الفترة', due_date: 'تاريخ الاستحقاق',
  invoice_date: 'تاريخ الفاتورة', paid_at: 'تاريخ السداد', payment_date: 'تاريخ الدفع',
  posting_date: 'تاريخ الترحيل', original_date: 'التاريخ الأصلي', effective_date: 'تاريخ السريان',
  start_date: 'تاريخ البداية', end_date: 'تاريخ النهاية', next_step_at: 'موعد الخطوة الجاية',
  reviewed_at: 'تاريخ المراجعة', offer_sent_at: 'تاريخ إرسال العرض',
  lessons_generated_until: 'الحصص مولّدة حتى', pause_hold_until: 'التعليق لحد',
  pause_return_date: 'تاريخ العودة', starts_at: 'الموعد', local_date: 'التاريخ',
  count: 'العدد',
  matched_rows: 'عدد الصفوف',
  // روابط بين السجلات
  family_id: 'الأسرة', child_id: 'الطفل', invoice_id: 'الفاتورة', payment_id: 'الدفعة',
  subscription_id: 'الاشتراك', teacher_id: 'المدرس', user_id: 'المستخدم', account_id: 'الحساب',
  journal_id: 'القيد', origin_id: 'المصدر', source_id: 'المصدر', source_type: 'نوع المصدر',
  draft_id: 'المسودة', credit_note_id: 'الإشعار الدائن', credit_application_id: 'تطبيق الرصيد',
  payment_reversal_id: 'عكس الدفعة', merged_into_id: 'اتدمجت في', source_family_id: 'الأسرة المصدر',
  allocation_id: 'التخصيص', reversal_id: 'العكس', entry_id: 'القيد', expense_id: 'المصروف',
  invoice_status_after: 'حالة الفاتورة بعد التغيير',
  // أسرة
  source_key: 'مصدر الأسرة', priority: 'الأولوية', next_step: 'الخطوة الجاية', assignee_id: 'المسؤول',
  out_of_market: 'خارج السوق', timezone: 'المنطقة الزمنية', timezone_source: 'مصدر المنطقة الزمنية',
  contact_opt_out: 'موقوف من الرسائل', ads_opt_out: 'موقوف من الإعلانات', stage_key: 'المرحلة',
  // اشتراك/تجربة
  capacity_override_reason_key: 'سبب تجاوز السعة', pause_note: 'ملاحظة التعليق',
  pause_warning_on: 'تحذير التعليق', stop_note: 'ملاحظة الإيقاف', stop_reason_key: 'سبب الإيقاف',
  report_level: 'مستوى التقرير', report_plan: 'خطة التقرير',
  report_lessons_per_week: 'حصص التقرير أسبوعيًا', default_join_url: 'لينك الحصة الافتراضي',
  max_weekly_minutes: 'أقصى دقائق أسبوعيًا', join_url: 'لينك الحصة',
  rescheduled_from: 'متأخرة عن', rescheduled_to_id: 'الحصة الجديدة',
  // مصروفات/رواتب
  category_code: 'التصنيف', payroll_id: 'مسير الرواتب',
};

/** حقول تقنية مش حدث بيزنس: مش بتتعرض كفرق، والحدث نفسه بيقول كل حاجة. */
export const HIDDEN_FIELDS: ReadonlySet<string> = new Set([
  'id', 'entity', 'entityId', 'entity_id', 'entity_type', 'requestId', 'request_id',
  'rows', 'checks', 'lines', 'history_id', 'jobs', 'events', 'dedupe_key', 'dedupe_keys',
  'idempotency_key', 'request_hash', 'parent_id', 'root_id', 'note_chars',
  // طوابع الوقت: الصف نفسه بتاريخه، وتغييرها لوحدها مش حدث يستاهل سطر
  'created_at', 'updated_at',
]);

/** حقول حساسة لكل كيان: مالهاش أي عرض في الساتر، حتى لصاحب أعلى صلاحية على الكيان. */
export const HIDDEN_BY_ENTITY: Readonly<Record<string, readonly string[]>> = {
  users: ['email', 'username', 'role', 'role_key', 'password_hash', 'totp_secret_enc', 'totp_pending_enc', 'totp_last_step', 'auth_version'],
};

/** حقول المبالغ: بتتقري بالوحدات الصغرى وبتتعرض بعملتها. */
export const MONEY_FIELDS: ReadonlySet<string> = new Set([
  'amount', 'subtotal', 'discount_total', 'discount_amount', 'total', 'credit_amount', 'debt_reduction',
  'paid_amount', 'balance', 'difference', 'ledger_balance', 'statement_balance', 'allocated', 'remaining',
]);

/** حقول 0/1: بتتعرض نعم/لا بدل رقم. */
export const BOOLEAN_FIELDS: ReadonlySet<string> = new Set([
  'contact_opt_out', 'ads_opt_out', 'out_of_market', 'active', 'totp_enabled', 'is_primary', 'has_whatsapp',
]);

/** حقول تاريخ بدون وقت — يوم في القاهرة، مش لحظة. */
export const DATE_FIELDS: ReadonlySet<string> = new Set([
  'period_start', 'period_end', 'due_date', 'invoice_date', 'paid_at', 'payment_date', 'posting_date',
  'original_date', 'effective_date', 'start_date', 'end_date', 'pause_return_date', 'pause_hold_until',
  'lessons_generated_until', 'offer_sent_at', 'local_date',
]);

/** قيم الحالة بالعربي — لكل كيان قاموسه، والقيمة الغريبة بتفضل زي ما هي بدل ما تختفي. */
const ENUMS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'invoices.status': { open: 'صادرة', partial: 'مسددة جزئيًا', paid: 'مسددة', void: 'ملغاة' },
  'invoice_drafts.status': { draft: 'مسودة', returned: 'مرتجعة', confirmed: 'اتصدرت', cancelled: 'ملغاة', superseded: 'اتستبدلت' },
  'subscriptions.status': { active: 'نشط', paused: 'متوقف مؤقتًا', stopped: 'متوقف', cancelled: 'ملغى', scheduled: 'مجدول' },
  'trials.status': { booked: 'محجوزة', attended: 'حضر', no_show: 'ماحضرش', cancelled: 'ملغاة', offered: 'اتعرضت', converted: 'اتحولت' },
  'payments.kind': { payment: 'دفعة', refund: 'مرتجع' },
  'users.role': { owner: 'مالك', admin: 'مدير', accountant: 'محاسب', sales: 'مبيعات', teacher: 'مدرس', marketing: 'تسويق' },
  'families.priority': { high: 'عالية', medium: 'متوسطة', low: 'منخفضة' },
  'families.timezone_source': { manual: 'يدوي', auto: 'تلقائي' },
  'credit_notes.status': { draft: 'مسودة', confirmed: 'مؤكد', voided: 'ملغى' },
};

/** نص مبلغ من الوحدات الصغرى — نفس تنسيق `billing/ui/money.ts` بالحرف (نسخة آمنة للـworker بدون عميل). */
export function moneyText(amount: unknown, currency: unknown): string | null {
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || typeof currency !== 'string' || !currency) return null;
  const n = BigInt(amount), abs = n < 0n ? -n : n;
  const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(abs / 100n);
  const fraction = new Intl.NumberFormat('en-US', { minimumIntegerDigits: 2, useGrouping: false }).format(abs % 100n);
  return (n < 0n ? '−' : '') + whole + '.' + fraction + ' ' + currency;
}

const instant = (value: string): string | null => {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) || !Number.isFinite(Date.parse(value))) return null;
  try { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: CAIRO_TZ, dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)); }
  catch { return null; }
};
const day = (value: string): string | null => {
  const iso = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !Number.isFinite(Date.parse(iso + 'T00:00:00Z'))) return null;
  try { return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: CAIRO_TZ, dateStyle: 'short' }).format(new Date(iso + 'T12:00:00Z')); }
  catch { return null; }
};

/**
 * قيمة حقل كنص للعرض. `null` معناها «مفيش قيمة» (بيتعرض كـ«—» لو الحقل اتغير لقيمة فاضية،
 * وبيسيب «من» فاضية لو الحقل جديد).
 * `siblings` هي بقية الحقول في نفس الصف — العملة بتتقرا منها.
 */
export function formatAuditValue(entity: string, field: string, value: unknown, siblings: Record<string, unknown> = {}): string | null {
  if (value === null || value === undefined) return null;
  if (value === '[REDACTED]') return null;
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا';
  if (BOOLEAN_FIELDS.has(field) && (value === 0 || value === 1)) return value === 1 ? 'نعم' : 'لا';
  if (MONEY_FIELDS.has(field) && typeof value === 'number') return moneyText(value, siblings['currency']) ?? String(value);
  if (typeof value === 'string') {
    const enumText = ENUMS[entity + '.' + field]?.[value];
    if (enumText) return enumText;
    if (DATE_FIELDS.has(field)) return day(value) ?? value;
    if (field.endsWith('_at')) return instant(value) ?? value;
    return value;
  }
  if (typeof value === 'number') return String(value);
  return null;
}

export const fieldLabel = (field: string): string => FIELD_LABELS[field] ?? field;
