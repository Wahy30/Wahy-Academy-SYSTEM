// نصوص أخطاء عربية واحدة (قرار أحمد النهائي 4 Dec 2026): مصري بسيط، سبب واحد + خطوة عملية واحدة،
// وصاحب القرار لو المستخدم مش قادر يحل المشكلة بنفسه. كود السبب بيتسجل في اللوج ومبيظهرش للموظف خالص.
import { API_ERROR_REASONS, type ApiErrorCode, type ApiErrorReason } from '../contracts/api';
export { REASON_TEXT } from '../shared/reason-text';
import { reasonText as sharedReasonText, reasonTextWithParams } from '../shared/reason-text';



// أسماء الحقول اللي بتوصل من التحقق المشترك. اللي مش هنا بنسيبه من غير اسم (مفيش كود داخلي على الشاشة).
const FIELD_LABELS: Record<string, string> = {
  name: 'الاسم', label: 'الاسم', reason: 'السبب', title: 'العنوان', note: 'الملاحظة', notes: 'الملاحظات',
  amount: 'المبلغ', currency: 'العملة', period: 'الشهر', date: 'التاريخ', phone: 'رقم التليفون', email: 'البريد الإلكتروني',
  username: 'اسم المستخدم', password: 'كلمة السر', current_password: 'كلمة السر الحالية', code: 'الكود', number: 'الرقم', description: 'الوصف', allocations: 'توزيعات الدفعة',
  // أسماء الحقول اللي بتظهر للموظف فعلًا في الشاشات (قائمة المالك المصححة، 4 Dec 2026)
  account_id: 'الحساب المستلم', duplicate_ack: 'الإقرار', reason_code: 'سبب المرتجع', reason_note: 'الملاحظة',
  // ٨ ديسمبر ٢٠٢٦: الأرقام اللي بتظهر في رسائل الخانات الغلط على شاشات الأسر والاشتراكات والفلوس.
  family_id: 'رقم الأسرة', child_id: 'الطفل', subscription_id: 'الاشتراك', invoice_id: 'الفاتورة',
  teacher_id: 'المدرس', lesson_id: 'الحصة',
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
  if (reason === 'field_unknown') {
    // قرار الأب ٨ ديسمبر ٢٠٢٦: الرسالة كانت بتقول «حدّث الصفحة» بدل ما تسمّي الخانة الغلط.
    return name === undefined
      ? 'الطلب فيه خانة النظام مش عارفها، فالحفظ اتوقف. حمّل الصفحة تاني وجرّب؛ لو المشكلة فضلت كلّم الإدارة.'
      : `الطلب فيه خانة اسمها «${name}» النظام مش عارفها، فالحفظ اتوقف. حمّل الصفحة تاني وجرّب؛ لو الخانة دي مش في الشاشة عندك كلّم الإدارة.`;
  }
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
export const READ_FAIL_TEXT = 'مش قادر أعرض البيانات دلوقتي. اضغط «تحديث البيانات» وجرّب تاني، ولو بتتكرر كلّم الإدارة.';
export const READ_OFFLINE_TEXT = 'مش قادر أوصل للنظام دلوقتي. اتأكد من الاتصال وجرّب تحديث الصفحة.';
export const ERROR_CODE_TEXT: Record<ApiErrorCode, string> = {
  unauthorized: 'الجلسة انتهت أو بيانات الدخول مش مقبولة، فالنظام مش عارف يكمّل الطلب ده. سجّل الدخول تاني وارجع لنفس الشاشة. أي حاجة في الصفحة مش محفوظة مش هتترجع لوحدها.',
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
/** نصوص القراءة اللي بتختلف عن نص الكود: نفس السبب، بس من غير كلام عن عملية اتحفظت أو اتسجلت. */
const READ_CODE_TEXT: Partial<Record<ApiErrorCode, string>> = {
  unavailable: 'الداتابيز مشغولة دلوقتي ومقدرناش نحمّل البيانات. استنى ١٠ ثواني وجرّب تاني.',
};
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
  // ٨ ديسمبر ٢٠٢٦: رفض قاعدة عمل من السيرفر (منع إيقاف حساب عليه حصص/اشتراكات، وكل منع شبهه).
  // السبب التفصيلي والأرقام المتأثرة بييجوا كـ`detail` من السيرفر، مش من الشاشة.
  business_rule_block: 'السيرفر رفض العملية دي لأنها هتأثر على بيانات شغالة. السبب التفصيلي والأرقام المتأثرة تحت — نفّذ خطوة الإصلاح اللي في السبب وبعدها جرّب تاني.',
  network: READ_OFFLINE_TEXT,
  // تنبيه «خدمة إصدار الفواتير مش متاحة» — كان نص مكتوب بالإيد جوه الكومبوننت، فكان بيزيح عن كلمة الزرار.
  // قراءة سياسة إصدار الفواتير رجعت 409: ده تعارض في السجل مش «البيانات اتغيّرت من وقت ما فتحت الصفحة».
  invoice_policy_conflict: `حصل تعارض في السجل، فمش قادرين نفتح إصدار الفواتير. راجع السجل المحاسبي الأول، وبعدها اضغط «${RETRY_LABEL}».`,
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
/** نص السجل لكود. undefined لو الكود مش مسجّل — والكومبوننت بيعرض العام، مش النص الحر.
 *  `params`: معاملات السبب من `details` (أسماء التوقيتين مثلًا) — لو السبب ليه قالب وكل معاملاته
 *  موجودة، الجملة الأدق هي اللي بتتعرض مرة واحدة بدل النص العام + تفصيل تحته. */
export function registeredText(code: string, params?: Readonly<Record<string, string | number>>): string | undefined {
  if (Object.prototype.hasOwnProperty.call(UI_ONLY_TEXT, code)) return UI_ONLY_TEXT[code as UiOnlyCode];
  if (Object.prototype.hasOwnProperty.call(ERROR_CODE_TEXT, code)) return ERROR_CODE_TEXT[code as ApiErrorCode];
  return reasonTextWithParams(code as ApiErrorReason, params) ?? reasonText(code);
}
export type ServerMessageRow = { match: string | readonly string[]; text: string };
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
  // ===== نصوص معتمدة ٨ ديسمبر ٢٠٢٦ (قايمة الـ١١٦: كل رسالة ليها نص عربي واحد بغض النظر عن الشاشة) =====
  server_teacher_not_found: { match: 'teacher not found', text: 'المدرس مش موجود، غالبًا اتمسح ملفه أو اتوقف. حمّل الصفحة تاني. لو لسه مش لاقيه، افتحه من مكانه في النظام.' },
  server_report_not_found: { match: 'report not found', text: 'التقرير مش موجود، غالبًا اتمسح أو اتعالج. حمّل الصفحة تاني. لو لسه مش لاقيه، افتحه من مكانه في النظام.' },
  server_template_not_found: { match: 'template not found', text: 'القالب اللي بتستخدمه مش موجود أو متوقف. حمّل الصفحة تاني واختار قالب مكتوب جنبه «مفعّل». لو مفيش ولا واحد، كلّم المالك يفعّل قالب.' },
  server_import_session_not_found: { match: 'import session not found', text: 'جلسة الاستيراد مش موجودة، غالبًا انتهت. ابدأ استيراد جديد من نفس المكان. لو مش لاقي مكان الاستيراد، كلّم المالك.' },
  server_users_only: { match: 'users only', text: 'الإجراء ده بيتعمل من حساب مستخدم داخل النظام بس، مش من حساب آلي. سجّل دخول بحسابك وبعدها جرّب تاني.' },
  server_child_not_found: { match: 'child not found', text: 'الطفل مش موجود في الأسرة دي، غالبًا اتمسح أو اتنقل. حمّل الصفحة تاني. لو لسه مش لاقيه، افتحه من مكانه في النظام.' },
  server_subscription_not_found: { match: 'subscription not found', text: 'الاشتراك مش موجود، غالبًا اتمسح أو اتدمجت الأسرة. حمّل الصفحة تاني. لو لسه مش لاقيه، افتحه من مكانه في النظام.' },
  server_invoice_issuance_requires_human_administration: { match: 'invoice issuance requires human administration', text: 'إصدار الفاتورة بيتعمل من حساب المالك أو الأدمن بس. خلّي المالك أو الأدمن يصدرها.' },
  server_ledger_read_requires_billing_readledger: { match: 'ledger read requires billing.readLedger', text: 'عرض دفتر الحسابات محتاج صلاحية «قراءة الدفتر». اطلبها من المالك من مكان الصلاحيات في النظام.' },
  server_price_unavailable: { match: 'price unavailable', text: 'السعر اللي بتأكّد عليه مش موجود أو اتغيّر. حمّل الصفحة تاني. لو لسه مش لاقيه، افتحه من مكانه في النظام.' },
  server_link_not_found: { match: 'link not found', text: 'رابط الدفع مش موجود، غالبًا اتمسح أو انتهت صلاحيته. اعمل رابط دفع جديد لنفس الفاتورة. لو مش لاقي الزرار، كلّم المالك.' },
  server_internal_error: { match: 'internal error', text: 'حصل خطأ مش متوقع في النظام، والعملية مش مضمون إنها اتسجلت. راجع العملية قبل ما تحاول تاني، ولو بتتكرر كلّم الإدارة.' },
  server_invoice_notes_require_the_notes_permission: { match: 'invoice notes require the notes permission', text: 'إضافة ملاحظات على الفاتورة محتاجة صلاحية الملاحظات. اطلبها من المالك من مكان الصلاحيات في النظام.' },
  server_review_requires_the_billing_review_permission: { match: 'review requires the billing review permission', text: 'مراجعة الفواتير محتاجة صلاحية «مراجعة الحسابات». اطلبها من المالك من مكان الصلاحيات في النظام.' },
  server_package_unavailable: { match: 'package unavailable', text: 'الباقة مش موجودة أو متوقفة. حمّل الصفحة تاني واختار باقة مكتوب جنبها «مفعّلة». لو مفيش ولا واحدة، كلّم المالك.' },
  server_staff_payroll_administration_required: { match: 'staff payroll administration required', text: 'مرتبات العاملين محتاجة صلاحية الإدارة. اطلبها من المالك من مكان الصلاحيات في النظام.' },
  server_staff_payroll_read_required: { match: 'staff payroll read required', text: 'عرض مرتبات العاملين محتاج صلاحية القراءة. اطلبها من المالك من مكان الصلاحيات في النظام.' },
  server_message_not_found: { match: 'message not found', text: 'الرسالة مش موجودة، غالبًا اتمسحت. حمّل الصفحة تاني. لو لسه مش لاقيها، افتحها من مكانها في النظام.' },
  server_2fa_is_not_configured_on_the_server: { match: '2FA is not configured on the server', text: 'التحقق الثنائي مش مفعّل، فالحساب أقل حماية. كلّم مسؤول النظام يفعّله من إعدادات الأمان.' },
  server_body_must_be_exactly_value_expected_value_reason: { match: 'body must be exactly {value, expected_value, reason}', text: 'حصل خطأ داخلي في الطلب، ومفيش حاجة اتغيرت. حمّل الصفحة تاني وجرّب. لو بتتكرر كلّم مسؤول النظام.' },
  server_unknown_or_non_editable_setting: { match: ['unknown or non-editable setting', 'unknown or non-editable config key'], text: 'الإعداد ده مش موجود أو مش قابل للتعديل من هنا. افتح شاشة الإعدادات واختار إعداد قابل للتعديل.' },
  server_integration_key_unavailable: { match: 'integration key unavailable', text: 'الربط مش متاح دلوقتي لأن فيه إعداد ناقص عند مسؤول النظام، ومش في حسابك. كلّم مسؤول النظام يظبطه.' },
  server_administration_required: { match: 'administration required', text: 'الإجراء ده محتاج صلاحية إدارة. اطلبها من المالك من مكان الصلاحيات في النظام.' },
  server_synthetic_old_chats_are_local_only: { match: 'synthetic old chats are local only', text: 'توليد المحادثات التجريبية مش متاح على النظام ده. لو محتاج محادثات تجريبية، كلّم مسؤول النظام.' },
  server_consent_not_found: { match: 'consent not found', text: 'سجل الموافقة مش موجود، غالبًا اتمسح أو اتحدّث من حد تاني. حمّل الصفحة تاني. لو لسه مش لاقيه، افتحه من مكانه في النظام.' },
  server_referral_ask_not_found: { match: 'referral ask not found', text: 'طلب الترشيح مش موجود، غالبًا اتعالج أو اتمسح. حمّل الصفحة تاني وشوف حالته. لو لسه مش لاقيه، افتحه من مكانه في النظام.' },
  server_contact_not_found: { match: 'contact not found', text: 'وسيلة الاتصال مش موجودة، غالبًا اتمسحت. حمّل الصفحة تاني. لو لسه مش لاقيها، افتحها من مكانها في النظام.' },
  server_needs_families_phones_read: { match: 'needs families.phones.read', text: 'عرض أرقام التليفونات محتاج صلاحية «قراءة تليفونات الأسر». اطلبها من المالك من مكان الصلاحيات في النظام.' },
  server_phone_search_needs_families_phones_read: { match: 'phone search needs families.phones.read', text: 'البحث برقم التليفون محتاج صلاحية «قراءة تليفونات الأسر». اطلبها من المالك من مكان الصلاحيات في النظام.' },
  server_referral_not_found: { match: 'referral not found', text: 'الترشيح مش موجود، غالبًا اتمسح أو اتلغى. حمّل الصفحة تاني. لو لسه مش لاقيه، افتحه من مكانه في النظام.' },
  server_role_cannot_run_the_backfill: { match: 'role cannot run the backfill', text: 'تعبئة البيانات القديمة مش متاحة لدور حسابك. كلّم المالك يشغّلها.' },
  server_unexpected_query: { match: 'unexpected query', text: 'حصل خطأ داخلي في الطلب، ومفيش حاجة اتغيرت. حمّل الصفحة تاني وجرّب. لو بتتكرر كلّم مسؤول النظام.' },
  server_payment_links_require_a_staff_user: { match: 'payment links require a staff user', text: 'إنشاء روابط الدفع بيتعمل من حساب موظف مخوّل، مش من حساب آلي. سجّل دخول بحساب موظف وبعدها اعمل الرابط.' },
  server_family_id_must_be_a_string: { match: 'family_id must be a string', text: 'رقم الأسرة وصل بشكل غلط، فالعملية ماتنفذتش. حمّل الصفحة تاني واختار الأسرة تاني. لو بتتكرر كلّم مسؤول النظام.' },
  server_no_fake_staging_family_example_com_example_test_: { match: 'no fake staging family (example.com / example.test) found', text: 'مفيش أسرة تجريبية بالنطاق ده على النظام. كلّم مسؤول النظام لو محتاج بيانات تجريبية.' },
  server_cutoff_must_be_a_valid_utc_iso_instant: { match: 'cutoff must be a valid UTC ISO instant', text: 'تاريخ القطع مش بصيغة صحيحة. اختار التاريخ من الحقل تاني وجرّب.' },
  server_weekly_report_accepts_no_query_parameters: { match: 'weekly report accepts no query parameters', text: 'حصل خطأ داخلي في الطلب، ومفيش حاجة اتغيرت. حمّل الصفحة تاني وجرّب. لو بتتكرر كلّم مسؤول النظام.' },
  server_invalid_system_health_query: { match: 'invalid system health query', text: 'حصل خطأ داخلي في الطلب، ومفيش حاجة اتغيرت. حمّل الصفحة تاني وجرّب. لو بتتكرر كلّم مسؤول النظام.' },
  server_lesson_not_found: { match: 'lesson not found', text: 'الحصة مش موجودة، غالبًا اتمسحت أو اتأجلت. حمّل الصفحة تاني. لو لسه مش لاقيها، افتحها من مكانها في النظام.' },
  server_invalid_task_query: { match: ['invalid task query', 'invalid tasks query'], text: 'فلتر المهام فيه قيمة مش مقبولة. افتح شاشة المهام تاني واختار من الفلاتر المتاحة.' },
  server_task_administration_required: { match: 'task administration required', text: 'إدارة المهام محتاجة صلاحية إدارية. اطلبها من المالك من مكان الصلاحيات في النظام.' },
  server_availability_not_found: { match: 'availability not found', text: 'فترة الإتاحة مش موجودة، غالبًا اتمسحت من حد تاني. حمّل الصفحة تاني. لو لسه مش لاقيها، افتحها من مكانها في النظام.' },
  server_trial_not_found: { match: 'trial not found', text: 'التجربة مش موجودة، غالبًا اتمسحت أو اتحجزت من حد تاني. حمّل الصفحة تاني. لو لسه مش لاقيها، افتحها من مكانها في النظام.' },
  server_invalid_json_or_utf_8: { match: 'invalid JSON or UTF-8', text: 'البيانات الجاية مش مقروءة، فالعملية ماتنفذتش. حمّل الصفحة تاني وأعد المحاولة.' },
  server_service_token_cannot_administer_user_accounts: { match: 'service token cannot administer user accounts', text: 'إدارة حسابات المستخدمين مش بتتعمل من حساب آلي. سجّل دخول بحساب المالك أو الأدمن.' },
};
const matchesOf = (row: ServerMessageRow): readonly string[] => typeof row.match === 'string' ? [row.match] : row.match;
const EXACT_LOOKUP: ReadonlyMap<string, string> = new Map(Object.values(SERVER_MESSAGE_TEXT).flatMap((r) => matchesOf(r).map((m) => [m, r.text] as const)));
/** نص عربي لرسالة سيرفر إنجليزية معروفة، أو undefined لو مش في الجدول (وقتها كود الخطأ بيتكلم). */
export function serverMessageText(message: unknown): string | undefined {
  if (typeof message !== 'string') return undefined;
  const text = message.trim();
  const exact = EXACT_LOOKUP.get(text);
  if (exact !== undefined) return exact;
  return undefined;
}

// ===== تفاصيل السيرفر (`details`): الحقيقة اللي بتضيع لو عرضنا نص الكود بس =====
// قرار المالك ٨ ديسمبر ٢٠٢٦: السجل كان بيشيل كود وحقل، ومش بيشيل `details`. السيرفر بيعرف رقم المستند
// المانع (فاتورة صادرة أو مسودة نشطة بنفس العملة وفترة متداخلة) وبيرجّعه في `details`، والموظف كان بيشوف
// «السجل ده موجود قبل كده» من غير الرقم. القوالب هنا هي المكان الوحيد اللي بيتبني فيه نص من تفاصيل —
// الشاشات مبتبنيش جملة من `details` بنفسها.
export type ErrorDetails = Readonly<Record<string, string>>;
/** LRI/PDI: رقم لاتيني جوه جملة عربية بيتقلب ترتيبه من غير العزل. */
const isolateLtr = (value: string) => `\u2066${value}\u2069`;
export const DETAILS_TEXT = {
  existing_reference: (reference: string, kind?: string) =>
    kind === 'draft'
      ? `فيه مسودة نشطة رقمها ${isolateLtr(reference)} بنفس العملة وفترة متداخلة. راجع المسودة دي بدل ما تعمل مسودة تانية.`
      : `فيه فاتورة صادرة رقمها ${isolateLtr(reference)} بنفس العملة وفترة متداخلة. راجع الفاتورة دي بدل ما تعمل مسودة تانية.`,
} as const;
/** جملة من تفاصيل السيرفر، أو undefined لو مفيش تفصيل يخص الموظف (زي مسودة من غير رقم). */
export function detailsText(details?: ErrorDetails): string | undefined {
  const reference = details?.existing_reference?.trim();
  if (!reference) return undefined;
  return DETAILS_TEXT.existing_reference(reference, details?.existing_kind);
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
  /** تفاصيل السيرفر المنظمة (رقم المستند المانع…) — بتتحوّل لنص من `DETAILS_TEXT` بس. */
  details?: ErrorDetails;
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

/** رسالة واحدة للموظف: إيه اللي حصل + خطوة واحدة. الترتيب: نص الشاشة ← تفاصيل السيرفر ← نص السيرفر العربي ← الرسالة العامة. */
export function errorText(facts: ErrorFacts = {}): string {
  if (facts.screenText) return facts.screenText;
  // التفاصيل (رقم المستند المانع) أسبق من أي نص عام: دي الحقيقة اللي السيرفر عارفها، والموظف محتاجها.
  const fromDetails = detailsText(facts.details);
  if (fromDetails) return fromDetails;
  const mapped = serverMessageText(facts.businessText);
  if (mapped) return mapped;
  const server = usableServerText(facts.businessText);
  if (server) return server;
  if (facts.network) return facts.read ? READ_OFFLINE_TEXT : 'حصلت مشكلة في الاتصال. جرّب تاني.';
  const code = isCode(facts.code) ? facts.code : 'internal';
  if (facts.read && code === 'internal') return READ_FAIL_TEXT;
  // نص الكود مكتوب لكتابة (بيتكلم عن «العملية» و«السجل»)، ومش بينفع لقايمة فشل تحميلها. القراءة ليها نصها.
  if (facts.read && READ_CODE_TEXT[code]) return READ_CODE_TEXT[code];
  return ERROR_CODE_TEXT[code];
}

// ===== نصوص حدود الخطأ (٨ ديسمبر ٢٠٢٦) =====
/** خطأ رندر حقيقي (عيب برمجي، مش فشل تحميل). نص مختلف عن بانر النشر عن قصد. */
export const RENDER_ERROR_TEXT = 'حصل خطأ غير متوقع في الصفحة. حدّث الصفحة، ولو المشكلة كملت كلّم الدعم.';
export const RENDER_ERROR_LABEL = 'تحديث الصفحة';
/**
 * نص شبكة الأمان في `index.html` — **مكرر عن قصد**.
 * السبب: السكريبت اللي بيعرضه مضمّن في `index.html` كسكريبت كلاسيكي، وبيشتغل في الحالة اللي الباندل فيها
 * فاشل تمامًا. أي `import` بيحوّله لموديول، وده بالظبط اللي بنحمي منه. فالنص لازم يبقى literal في الـHTML،
 * والقيمة هنا هي المرجع اللي تست المطابقة بيقارن بيه — لو اتنين منهم اتغيّروا لوحدهم، التست بيفشل.
 */
export const BOOT_FAIL_TEXT = 'الصفحة ما حملتش. اضغط تحديث، ولو المشكلة كملت كلّم الدعم.';
export const BOOT_FAIL_LABEL = 'تحديث الصفحة';
