// نصوص أخطاء عربية واحدة (قرار أحمد النهائي 4 Dec 2026): مصري بسيط، سبب واحد + خطوة عملية واحدة،
// وصاحب القرار لو المستخدم مش قادر يحل المشكلة بنفسه. كود السبب بيتسجل في اللوج ومبيظهرش للموظف خالص.
import { API_ERROR_REASONS, type ApiErrorCode, type ApiErrorReason } from '../contracts/api';
export { REASON_TEXT } from '../shared/reason-text';
import { reasonText as sharedReasonText } from '../shared/reason-text';



// أسماء الحقول اللي بتوصل من التحقق المشترك. اللي مش هنا بنسيبه من غير اسم (مفيش كود داخلي على الشاشة).
const FIELD_LABELS: Record<string, string> = {
  name: 'الاسم', label: 'الاسم', reason: 'السبب', title: 'العنوان', note: 'الملاحظة', notes: 'الملاحظات',
  amount: 'المبلغ', currency: 'العملة', period: 'الشهر', date: 'التاريخ', phone: 'رقم التليفون', email: 'البريد الإلكتروني',
  username: 'اسم المستخدم', password: 'كلمة السر', current_password: 'كلمة السر الحالية', code: 'الكود', number: 'الرقم', description: 'الوصف', allocations: 'توزيعات الدفعة',
  // أسماء الحقول اللي بتظهر للموظف فعلًا في الشاشات (قائمة المالك المصححة، 4 Dec 2026)
  account_id: 'الحساب المستلم', duplicate_ack: 'الإقرار', reason_code: 'سبب المرتجع', reason_note: 'الملاحظة',
  requester_user_id: 'مقدم الطلب', status: 'الحالة', posting_date: 'تاريخ الترحيل', source_id: 'رقم السجل', payment_id: 'رقم الدفعة', reference: 'المرجع', active: 'حالة الحساب',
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
  return sharedReasonText(reason);
}

// ===== مسار واحد لرسالة الخطأ (مرحلة D) =====
// كل رسالة خطأ بتظهر للموظف بتتولد من هنا: خريطة كود الخطأ ← نص عربي واحد فيه إيه اللي حصل وخطوة واحدة،
// وبعدها صاحب القرار لو الموظف مش قادر يحل المشكلة بنفسه. مفيش كود إنجليزي ولا رسالة سيرفر خام بتوصل للشاشة؛
// كود السبب والرسالة الأصلية بيتسجلوا في اللوج بس.
export const FORBIDDEN_TEXT = 'حسابك ملوش صلاحية يعمل الإجراء ده. كلّم المالك أو المحاسب المسؤول.';
/** نص فشل قراءة: مفيش عملية كتابة اتعملت، فممنوع نقول للمستخدم «العملية مش مضمون إنها اتسجّلت». */
export const READ_FAIL_TEXT = 'مش قادر أعرض البيانات دلوقتي. حدّث الصفحة وجرّب تاني، ولو بتتكرر كلّم الإدارة.';
export const READ_OFFLINE_TEXT = 'مش قادر أوصل للنظام دلوقتي. اتأكد من الاتصال وجرّب تحديث الصفحة.';
export const ERROR_CODE_TEXT: Record<ApiErrorCode, string> = {
  unauthorized: 'الجلسة انتهت أو بيانات الدخول مش مقبولة، فالنظام مش عارف ينفّذ العملية دي. سجّل الدخول تاني وارجع لنفس الشاشة. أي حاجة في الصفحة مش محفوظة مش هتترجع لوحدها.',
  forbidden: FORBIDDEN_TEXT,
  csrf: 'الصفحة قديمة فالنظام رفض الطلب. حدّث الصفحة وجرّب تاني.',
  not_found: 'السجل المطلوب مش موجود في النظام، يا إما اتمسح يا إما الرابط قديم. ارجع للقائمة وافتحه من هناك، ولو لسه مش لاقيه كلّم المسؤول.',
  validation: 'فيه بيانات ناقصة أو مش صح. راجع الخانات المعلّمة.',
  conflict: 'البيانات اتغيّرت من وقت ما فتحت الصفحة. حدّثها وراجع التغيير قبل ما تأكّد تاني.',
  rate_limited: 'عملت محاولات كتير ورا بعض. استنى شوية وجرّب تاني.',
  unavailable: 'الداتابيز مشغولة دلوقتي ومقدرناش ننفّذ الطلب. استنى ١٠ ثواني وجرّب تاني، واتأكد من السجل قبل ما تعيد العملية.',
  internal: 'حصل خطأ مش متوقع في النظام، والعملية دي مش مضمون إنها اتسجلت. اتأكد من السجل قبل ما تحاول تاني، ولو بتتكرر كلّم الإدارة وابعتلها وقت المحاولة.',
};

/** حقائق الخطأ اللي مسار الرسائل محتاجها — من غير أي اعتماد على كلاسات الشبكة. */
export type ErrorFacts = {
  status?: number;
  /** كود الخطأ من العقد (conflict/validation/…)؛ أي حاجة غريبة بتتعامل كـ internal. */
  code?: string;
  /** نص قاعدة العمل العربي اللي السيرفر رجّعه (بيتفلتر هنا كمان كأمان تاني). */
  businessText?: string;
  /** نص الحالة اللي الشاشة عرّفته لحالة تعارض معروفة. */
  screenText?: string;
  /** قراءة بس: مفيش كتابة اتعملت. */
  read?: boolean;
  /** فشل اتصال: مفيش رد من السيرفر خالص. */
  network?: boolean;
};

const isCode = (value: unknown): value is ApiErrorCode => typeof value === 'string' && Object.hasOwn(ERROR_CODE_TEXT, value);
/** نفس فلتر api(): نص عربي، مقصوص، ومش رسالة داخلية طويلة. */
const usableServerText = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text && text.length <= 300 && /[\u0600-\u06FF]/.test(text) ? text : undefined;
};

/** رسالة واحدة للموظف: إيه اللي حصل + خطوة واحدة. الترتيب: نص الشاشة ← نص السيرفر العربي ← الرسالة العامة. */
export function errorText(facts: ErrorFacts = {}): string {
  if (facts.screenText) return facts.screenText;
  const server = usableServerText(facts.businessText);
  if (server) return server;
  if (facts.network) return facts.read ? READ_OFFLINE_TEXT : 'حصلت مشكلة في الاتصال. جرّب تاني.';
  const code = isCode(facts.code) ? facts.code : 'internal';
  if (facts.read && code === 'internal') return READ_FAIL_TEXT;
  return ERROR_CODE_TEXT[code];
}
