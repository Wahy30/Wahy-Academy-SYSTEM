// نصوص أخطاء عربية واحدة (قرار أحمد النهائي 4 Dec 2026): مصري بسيط، سبب واحد + خطوة عملية واحدة،
// وصاحب القرار لو المستخدم مش قادر يحل المشكلة بنفسه. كود السبب بيتسجل في اللوج ومبيظهرش للموظف خالص.
import { API_ERROR_REASONS, type ApiErrorReason } from '../contracts/api';

export const REASON_TEXT: Record<ApiErrorReason, string> = {
  // تعارض — 409
  period_locked: 'الشهر ده مقفول فمينفعش تتسجل فيه. لو المستند لازم يفضل في الشهر ده، كلّم المالك. ولو التاريخ نفسه غلط، راجعه مع المحاسب المسؤول.',
  period_changed: 'حد تاني غيّر حالة الشهر في نفس الوقت. حمّل الصفحة تاني وشوف الحالة قبل ما تأكّد.',
  period_needs_reconciliation: 'قبل ما تقفل الشهر لازم أرقام الشهر تبقى متطابقة. خلّص البنود المعلقة وبعدها اقفل الشهر.',
  period_has_draft_journals: 'فيه قيود لسه مسودة في الشهر، فمينفعش يتقفل. اعتمدها من سجل التغييرات المحاسبية وبعدها اقفل الشهر.',
  record_changed: 'حد تاني عدّل السجل ده في نفس الوقت. حمّل الصفحة تاني وراجع التغيير قبل ما تحفظ.',
  duplicate_record: 'السجل ده موجود قبل كده. راجع السجل الموجود قبل ما تضيفه تاني.',
  insufficient_balance: 'الرصيد المتاح مش كافي للعملية دي. راجع المبلغ والرصيد، ولو مش واضح كلّم المحاسب المسؤول.',
  invalid_state: 'السجل في حالة مينفعش معاها الإجراء ده. حمّل الصفحة تاني وابدأ من الخطوة المسموحة، ولو مش واضح كلّم المحاسب المسؤول.',
  // صلاحية — 403
  not_permitted: 'حسابك ملوش صلاحية يعمل العملية دي. لو محتاجها كلّم المالك أو المحاسب المسؤول.',
  maker_checker: 'مينفعش تعتمد عملية انت عملتها بنفسك. خلّي حد تاني (المالك أو محاسب مسؤول) يعتمدها.',
  recorder_cannot_reverse: 'مينفعش تلغي عملية انت سجلتها بنفسك. لازم حد تاني (المالك أو محاسب مسؤول) يعملها.',
  // تحقق — 400
  field_required: 'فيه بيانات ناقصة أو مش صح. راجع الخانات المعلّمة.',
  field_too_long: 'النص في الخانة أطول من المسموح. اختصره وبعدها احفظ.',
  field_invalid_format: 'فيه بيانات ناقصة أو مش صح. راجع الخانات المعلّمة.',
  field_unknown: 'فيه بيانات مش متوقعة في الطلب. حمّل الصفحة تاني وجرّب، ولو بتتكرر كلّم الإدارة.',
  too_many_matches: 'فيه أكتر من 50 عملية شبه دي، ومراجعتها مرة واحدة مش آمنة. ضيّق البحث بالعائلة أو المبلغ وبعدها راجع.',
  // 500
  unexpected: 'حصل خطأ مش متوقع. اتأكد إن العملية ما اتسجلتش قبل ما تحاول تاني، ولو بتتكرر كلّم الإدارة.',
};

// أسماء الحقول اللي بتوصل من التحقق المشترك. اللي مش هنا بنسيبه من غير اسم (مفيش كود داخلي على الشاشة).
const FIELD_LABELS: Record<string, string> = {
  name: 'الاسم', label: 'الاسم', reason: 'السبب', title: 'العنوان', note: 'الملاحظة', notes: 'الملاحظات',
  amount: 'المبلغ', currency: 'العملة', period: 'الشهر', date: 'التاريخ', phone: 'رقم التليفون', email: 'البريد الإلكتروني',
  username: 'اسم المستخدم', code: 'الكود', number: 'الرقم', description: 'الوصف', allocations: 'توزيعات الدفعة',
  // أسماء الحقول اللي بتظهر للموظف فعلًا في الشاشات (قائمة المالك المصححة، 4 Dec 2026)
  account_id: 'الحساب المستلم', duplicate_ack: 'الإقرار', reason_code: 'سبب الرفض', reason_note: 'الملاحظة',
  requester_user_id: 'مقدم الطلب', status: 'الحالة',
};

const isReason = (v: unknown): v is ApiErrorReason => typeof v === 'string' && (API_ERROR_REASONS as readonly string[]).includes(v);
const fieldLabel = (field: unknown) => typeof field === 'string' ? FIELD_LABELS[field] : undefined;

/** نص واحد للمستخدم: إيه اللي حصل + خطوة عملية واحدة. undefined لو السبب مش معروف. */
export function reasonText(reason: unknown, field?: unknown): string | undefined {
  if (!isReason(reason)) return undefined;
  const name = fieldLabel(field);
  if (name !== undefined) {
    if (reason === 'field_required') return `${name} مطلوب. املأ الخانة المعلّمة وبعدها احفظ.`;
    if (reason === 'field_too_long') return `${name} أطول من المسموح. اختصر النص وبعدها احفظ.`;
    if (reason === 'field_invalid_format') return `صيغة ${name} مش مقبولة. صحّح الخانة المعلّمة وبعدها احفظ.`;
  }
  return REASON_TEXT[reason];
}
