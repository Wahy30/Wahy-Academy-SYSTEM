// مفاتيح وحدة families — ثابتة في الكود، والأسماء المعروضة من settings (labels.<catalog>.<key>).
// ممنوع منطق على الاسم العربي. مفتاح جديد = سطر هنا ويتراجع.
// TODO(مراجعة المالك): القوائم دي اقتراح أولي — المالك يأكدها أو يعدلها قبل أي بيانات حقيقية.

/** مصدر الكارت (إجباري). */
export const SOURCE_KEYS = ['whatsapp_ad', 'instagram', 'messenger', 'organic_whatsapp', 'referral', 'website', 'old_chat', 'other'] as const;
export const SOURCE_LABELS: Record<(typeof SOURCE_KEYS)[number], string> = {
  whatsapp_ad: 'إعلان واتساب',
  instagram: 'إنستجرام',
  messenger: 'ماسنجر',
  organic_whatsapp: 'واتساب مباشر',
  referral: 'ترشيح',
  website: 'الموقع',
  old_chat: 'محادثة قديمة',
  other: 'أخرى',
};

/** أسئلة التأهيل الأساسية (CLAUDE.md §٧ «تعريف المؤهل»). */
export const QUALIFICATION_QUESTION_KEYS = ['child_age', 'child_level', 'goal', 'timezone', 'preferred_times', 'email', 'service_interest'] as const;
export const QUALIFICATION_QUESTION_LABELS: Record<(typeof QUALIFICATION_QUESTION_KEYS)[number], string> = {
  child_age: 'سن الطفل',
  child_level: 'المستوى',
  goal: 'الهدف',
  timezone: 'المنطقة الزمنية',
  preferred_times: 'الأوقات المناسبة',
  email: 'الإيميل',
  service_interest: 'مهتم بخدمة بنقدمها؟',
};

export const OBJECTION_KEYS = ['price', 'schedule', 'teacher_gender', 'online_doubt', 'consult_spouse', 'needs_time', 'other'] as const;
export const OBJECTION_LABELS: Record<(typeof OBJECTION_KEYS)[number], string> = {
  price: 'السعر',
  schedule: 'المواعيد',
  teacher_gender: 'نوع المدرس',
  online_doubt: 'مش مقتنع بالأونلاين',
  consult_spouse: 'هيستشير الطرف التاني',
  needs_time: 'محتاج وقت يفكر',
  other: 'أخرى',
};

export const CHILD_LEVEL_KEYS = ['beginner', 'intermediate', 'advanced'] as const;
export const CHILD_LEVEL_LABELS: Record<(typeof CHILD_LEVEL_KEYS)[number], string> = {
  beginner: 'مبتدئ',
  intermediate: 'متوسط',
  advanced: 'متقدم',
};

/** من الخدمات المؤكدة بس (CLAUDE.md §١٤ ملاحظة). */
export const CHILD_GOAL_KEYS = ['recitation', 'tajweed', 'memorization', 'quran_circle', 'islamic_studies', 'arabic'] as const;
export const CHILD_GOAL_LABELS: Record<(typeof CHILD_GOAL_KEYS)[number], string> = {
  recitation: 'تصحيح التلاوة',
  tajweed: 'التجويد',
  memorization: 'التحفيظ والمراجعة',
  quran_circle: 'حلقات القرآن',
  islamic_studies: 'الدراسات الإسلامية',
  arabic: 'قواعد اللغة العربية',
};

export const RELATIONS = ['father', 'mother', 'guardian', 'other'] as const;
export const TEACHER_GENDER_PREFS = ['male', 'female', 'any'] as const;
export const PRIORITIES = ['hot', 'warm', 'cold'] as const;

/**
 * سبب إخفاء الهوية (مراجعة الأمان نقطة ٤): مفتاح من قائمة ثابتة — مفيش نص حر ممكن يتكتب فيه اسم في audit_log.
 * TODO(الواجهة): الأسماء المعروضة. TODO(مراجعة المالك): القائمة.
 */
export const ANONYMIZE_REASON_KEYS = ['erasure_request', 'legal_request', 'test_data', 'other'] as const;

/** أسباب اقتراح الأولوية (المساعد بيختار مفتاح — مفيش نص حر في الأحداث). */
export const PRIORITY_REASON_KEYS = ['asked_price', 'set_schedule', 'quick_reply', 'interested_hesitant', 'went_silent', 'not_interested'] as const;
export type PriorityReasonKey = (typeof PRIORITY_REASON_KEYS)[number];
export const PRIORITY_REASON_LABELS: Record<PriorityReasonKey, string> = {
  asked_price: 'سأل عن السعر',
  set_schedule: 'حدد مواعيد مناسبة',
  quick_reply: 'بيرد بسرعة',
  interested_hesitant: 'مهتم بس متردد',
  went_silent: 'سكت بعد آخر رسالة',
  not_interested: 'مش مهتم',
};
