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

/** خطوات إصلاح مشتركة لعطل كتابة (حفظ/تأكيد/مرتجع). أفعال الموظف يقدر يعملها فعلًا — مفيش «راجع مع المسؤول». */
export const WRITE_FAIL_STEPS: [string, ...string[]] = [
  'جرّب العملية تاني بعد شوية — الزرار اللي عملت بيه العملية لسه في مكانه.',
  'لو لسه بتفشل، ابعت للمالك اسم العملية ووقتها. متكررهاش أكتر من مرة.',
];
/** خطوات إصلاح مشتركة لعطل قراءة (الشاشة مش قادرة تجيب بياناتها).
 *  مش بتفترض إن الشريط فيه زرار تحديث: الخطوة بتشتغل مع الزرار ومن غيره، لأن `ErrorState` بترسم `retry`
 *  بس لما الموضع يبعته. */
export const READ_FAIL_STEPS: [string, ...string[]] = [
  'اضغط «تحديث البيانات» في الشريط ده — لو الزرار مش موجود، اطلع من الشاشة وارجع لها.',
  'لو لسه بيحصل، ابعت للمالك اسم الشاشة ووقت المحاولة.',
];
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

// ===== رسائل السيرفر الإنجليزية اللي بتوصل لواجهة عربية =====
// قرار 7 ديسمبر 2026 (طلب المالك): الخريطة كانت مفهرسة بكود الخطأ بس، و«validation» واحدة بتغطي
// خانة غلط وفلتر غلط بنفس النص. كل صف هنا ليه اسم مفتاح، ونص السيرفر بالحرف (match)، ونص عربي واحد (text).
// القاعدة: مفيش صف من غير نص إنجليزي متأكدين إنه موجود في كود السيرفر — اللي مش موجود مبيتضافش.
const SESSION_TEXT = ERROR_CODE_TEXT.unauthorized;
const PERMISSION_TEXT = 'الإجراء ده مش لحسابك. كلّم المالك أو المحاسب المسؤول، ولو المفروض يكون عندك الصلاحية قول له الإجراء اللي بتحاول تعمله.';
// ملاحظة جرد 7 ديسمبر 2026 (جيميناي): أربع رسائل طلعت من الجرد ومش موجودة في كود السيرفر بالنص ده،
// فمتحوّلتش ومتضافتش هنا — عشان محدش يرجع يجيبها تاني:
//   invalid ledger report period or kind  (المسار ده بيرجّع عربي أصلاً: ledger-reports.ts)
//   invalid payroll request fields        (الموجود: invalid staff payroll request fields)
//   payroll payment exceeds outstanding   (الموجود: expense payment exceeds outstanding)
//   unsupported reconciliation issue      (الموجود: reconciliation issue already accepted / not found)
/**
 * كود الخطأ اللي الشاشة بتبعته للكومبوننت — كود API أو سبب. **النص مش بيتكتب في الشاشة.**
 * (قرار المالك ٨ ديسمبر ٢٠٢٦: مفيش رسالة خطأ من غير كود مسجّل.)
 */
/** نصوص ليها كود في الواجهة بس (مش كود API): انقطاع الشبكة مش كود سيرفر. */
/** كلمة الزرار الوحيدة اللي بتعمل «حمّل البيانات تاني» في السيستم. أي نص بيشاور على الزرار ده بياخد الكلمة من هنا. */
export const RETRY_LABEL = 'تحديث البيانات';
export const UI_ONLY_TEXT = {
  network: READ_OFFLINE_TEXT,
  // تنبيه «خدمة إصدار الفواتير مش متاحة» — كان نص مكتوب بالإيد جوه الكومبوننت، فكان بيزيح عن كلمة الزرار.
  invoice_unavailable: `مش قادرين نفتح إصدار الفواتير دلوقتي. اضغط «${RETRY_LABEL}» تحت، ولو المشكلة فضلت المالك يراجع تفعيل الخدمة لحسابك. ما اتفترضتش أي مبالغ.`,
  // تنبيه المرتبات — كان نص مكتوب بالإيد جوه الكومبوننت، وبيقول «جرّب تحديث الصفحة» والزرار «تحديث البيانات».
  payroll_unavailable: `مش قادرين نحمّل بيانات المرتبات دلوقتي. اضغط «${RETRY_LABEL}» تحت، ولو المشكلة فضلت المالك هو اللي يقدر يراجع صلاحيتك.`,
  // نصوص شاشات مش ليها كود سيرفر. دخلت بنفس صياغتها الحالية (قرار المالك ٨ ديسمبر ٢٠٢٦)،
  // والصياغة محتاجة تحسين: «راجع بيانات الحل» مش بتقول إيه الناقص.
  form_invalid: 'راجع بيانات الاشتراك والجدول.',
  subscription_invalid: 'راجع بيانات الاشتراك.',
  subscription_changed: 'الاشتراك اتغير. ارجع للتفاصيل وحدّث البيانات.',
  child_list_limit: 'قائمة الطفل وصلت لحد النتائج. مش ممكن نتحقق بأمان من العملية.',
  review_done_list: 'تمت مراجعة القائمة. ممكن تبدأ محاولة جديدة بعد مراجعة المدخلات.',
  review_done_lifecycle: 'تمت مراجعة الاشتراك. ممكن تبدأ محاولة جديدة بعد مراجعة البيانات.',
  conflict_invalid: 'راجع بيانات الحل.',
  conflict_data_invalid: 'راجع بيانات التضارب.',
  review_done_conflict: 'تمت مراجعة التضارب. راجع المدخلات قبل محاولة جديدة.',
} as const;
export type UiOnlyCode = keyof typeof UI_ONLY_TEXT;
export type UiErrorCode = ApiErrorCode | ApiErrorReason | UiOnlyCode;
/** الكود العام اللي بيتعرض لما مفيش كود — مش نص السيرفر الحر (الباب الخلفي). */
export const GENERIC_ERROR_CODE: ApiErrorCode = 'internal';
/** نص السجل لكود. undefined لو الكود مش مسجّل — والكومبوننت بيعرض العام، مش النص الحر. */
export function registeredText(code: string): string | undefined {
  if (Object.prototype.hasOwnProperty.call(UI_ONLY_TEXT, code)) return UI_ONLY_TEXT[code as UiOnlyCode];
  if (Object.prototype.hasOwnProperty.call(ERROR_CODE_TEXT, code)) return ERROR_CODE_TEXT[code as ApiErrorCode];
  return reasonText(code);
}
export type ServerMessageRow = { match: string; text: string };
export const SERVER_MESSAGE_TEXT: Record<string, ServerMessageRow> = {
  // الـ٩ اللي جت من القياس — اللي منها متأكد في الكود بس
  unauthorized_login_required: { match: 'login required', text: SESSION_TEXT },
  not_found_generic: { match: 'not found', text: ERROR_CODE_TEXT.not_found },
  invalid_query_parameters: { match: 'invalid query parameters', text: 'الرابط اللي فتحته فيه فلتر مش مدعوم أو مكرر، فالطلب اترفض. شيل الفلتر من الرابط أو ارجع للقايمة وافتح الصفحة من غير بارامترات.' },
  source_type_changed: { match: 'source type changed', text: 'نوع مصدر القيد اتغيّر بعد ما الصفحة اتفتحت، فالتعديل اترفض. حمّل الصفحة تاني واعمل التعديل على النوع الحالي، ولو النوع نفسه محتاج يتغيّر كلّم المحاسب المسؤول.' },
  record_changed_reload: { match: 'record changed since you loaded it; reload', text: 'السجل اتغير من ساعة ما فتحته، فالحفظ اترفض. حمّل الصفحة تاني وراجع الفرق قبل ما تحفظ تاني.' },
  // نفس العيلة: رسايل دخول تانية موجودة في السيرفر بنفس المعنى
  unauthorized_login_first: { match: 'login first', text: SESSION_TEXT },
  unauthorized_login_again: { match: 'login again', text: SESSION_TEXT },
  // رسائل إنجليزية متأكدة في الكود وبتوصل لنفس الشاشات
  validation_unexpected_fields: { match: 'unexpected fields', text: 'الطلب فيه خانة زيادة مش من الفورم، فمتحفظش. حدّث الصفحة وجرّب تاني، ولو بتتكرر كلّم الإدارة وابعتلها وقت المحاولة.' },
  forbidden_owner_required: { match: 'owner required', text: PERMISSION_TEXT },
  forbidden_owner_or_admin_required: { match: 'owner or admin required', text: 'الإجراء ده للمالك أو الأدمن بس. كلّم المالك لو محتاجه.' },
  forbidden_ledger_administration_required: { match: 'ledger administration required', text: 'تعديل الحسابات والقيود محتاج صلاحية إدارة مالية. كلّم المحاسب المسؤول أو المالك.' },
  forbidden_expense_write: { match: 'expense write requires owner, admin or accountant', text: 'تسجيل المصروفات للمالك أو الأدمن أو المحاسب بس. كلّم المحاسب المسؤول لو محتاج تسجّله.' },
  conflict_card_anonymized: { match: 'card was anonymized', text: 'بيانات الأسرة دي اتمسحت لأغراض الخصوصية، فمينفعش تتعدّل من هنا. كلّم المالك لو محتاج تعديل.' },
  conflict_cannot_merge_anonymized: { match: 'cannot merge an anonymized card', text: 'مينفعش تدمج أسرة بياناتها اتمسحت لأغراض الخصوصية. اختار أسرة تانية، ولو التدميج ده لازم كلّم المالك.' },
  conflict_family_merging_retry: { match: 'family is being merged; retry', text: 'فيه عملية تدميج شغالة على الأسرة دي دلوقتي. استنى ثانية وجرّب تاني — مش محتاج تعيد أي إدخال.' },
  validation_invalid_spend_account_or_month: { match: 'invalid spend account or Cairo month', text: 'الحساب أو شهر المصروف مش مقبول. اختار حساب من القايمة وشهر من نفس السنة المالية وجرّب تاني.' },
  validation_invalid_staff_payroll_fields: { match: 'invalid staff payroll request fields', text: 'بيانات طلب المرتب فيها خانة غلط أو ناقصة. راجع الموظف والمبلغ والشهر، وصحّح الخانة المعلّمة قبل الحفظ.' },
  conflict_expense_payment_exceeds_outstanding: { match: 'expense payment exceeds outstanding', text: 'المبلغ أكبر من المتبقي على البند ده. قلّل المبلغ للمتبقي أو سجّل الباقي في بند تاني.' },
};
/** رسائل آخرها بيتغيّر (زي «family merged into <id>») — بتتطابق بالبادئة قبل الرجوع لكود الخطأ. */
const SERVER_MESSAGE_PREFIX: ReadonlyArray<readonly [string, string]> = [
  ['family merged into ', 'الأسرة دي مدمجة في أسرة تانية، فالسجل ده اتحوّل. افتح الأسرة الجديدة من قايمة الأسر.'],
];
const EXACT_LOOKUP: ReadonlyMap<string, string> = new Map(Object.values(SERVER_MESSAGE_TEXT).map((r) => [r.match, r.text]));
/** نص عربي لرسالة سيرفر إنجليزية معروفة، أو undefined لو مش في الجدول (وقتها كود الخطأ بيتكلم). */
export function serverMessageText(message: unknown): string | undefined {
  if (typeof message !== 'string') return undefined;
  const text = message.trim();
  const exact = EXACT_LOOKUP.get(text);
  if (exact !== undefined) return exact;
  for (const [prefix, arabic] of SERVER_MESSAGE_PREFIX) if (text.startsWith(prefix)) return arabic;
  return undefined;
}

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
  const mapped = serverMessageText(facts.businessText);
  if (mapped) return mapped;
  const server = usableServerText(facts.businessText);
  if (server) return server;
  if (facts.network) return facts.read ? READ_OFFLINE_TEXT : 'حصلت مشكلة في الاتصال. جرّب تاني.';
  const code = isCode(facts.code) ? facts.code : 'internal';
  if (facts.read && code === 'internal') return READ_FAIL_TEXT;
  return ERROR_CODE_TEXT[code];
}
