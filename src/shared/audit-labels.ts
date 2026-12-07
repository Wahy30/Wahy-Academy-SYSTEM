// ترجمة أكشن سجل المراجعة لنص عربي قصير يظهر في الشاتر. مفيش كود إنجليزي على الشاشة (قاعدة الرسائل).
// أي أكشن مش في القايمة بيرجع «تحديث على السجل» — أوضح من كود خام ومش مضلّل.
const LABELS: Record<string, string> = {
  create: 'اتسجل', update: 'اتعدّل', delete: 'اتشال', merge: 'اتدمج', anonymize: 'اتخفى',
  issue: 'اتصدرت', confirm: 'اتأكد', cancel: 'اتلغى', void: 'اتلغى', post: 'اترحّل', defer: 'اتأجل',
  review: 'اتراجع', approve: 'اتعتمد', reject: 'اترفض', reverse: 'اتعكس', restore: 'اترجع',
  mark_read: 'اتقري', status_correction: 'اتصححت حالته', cancel_lesson: 'اتلغت الحصة', hold: 'اتعلقت',
  resume: 'اتستأنفت', pause: 'اتوقفت مؤقتًا', stop: 'اتوقفت نهائيًا', assign: 'اتغيّر المسؤول',
  payment: 'اتسجلت دفعة', refund: 'اتسجل مرتجع', credit_note: 'اتسجل إشعار دائن', login: 'دخل', logout: 'خرج',
  password_reset: 'اتغيرت كلمة السر', suspend: 'اتوقف', unsuspend: 'اترجع للعمل', backfill: 'اتعمل بأثر رجعي',
  // الأحداث الأمنية (المرحلة ٣): كل واحد ليه سطر مفهوم بدل «تحديث على السجل».
  password_change: 'غيّر كلمة السر', password_reset_redeem: 'استخدم كود استعادة كلمة السر', email_code: 'اتبعتله كود على الإيميل',
  totp_enroll_start: 'بدأ تسجيل المصادقة الثنائية', totp_used: 'استخدم كود المصادقة الثنائية', mfa: 'دخل بتحقق ثنائي',
  revoke_all: 'قفل كل الجلسات', suspend_teacher: 'اتوقف مدرس', lift_suspension: 'اتشال تعليق المدرس',
};
export const auditActionText = (action: string): string => LABELS[action] ?? 'تحديث على السجل';

/**
 * أكشنات داخلية مش أحداث أعمال: كتابة كاش المرحلة (`stage_cache`) وتفاصيل الدمج الفرعية (`merge_*`).
 * بتفضل في سجل المراجعة زي ما هي، بس مش بتتحول لسطر في الشاتر — وإلا الشاتر يبقى ضجيج.
 */
export const isChatterNoise = (action: string): boolean => action === 'stage_cache' || action.startsWith('merge_') || SECURITY_NOISE.has(action);
/** أحداث أمنية داخلية: نسخ إصدار الجلسة، فحص كود، وتصفير عدّاد المحاولات — كتابة تقنية مش حدث بيتقرأ. */
const SECURITY_NOISE = new Set(['auth_version_bump', 'auth_version_keep', 'revoke_previous', 'totp_step', 'reset']);
/** نفس القاعدة في SQL، لعمود `a.action` في audit_log. */
export const CHATTER_AUDIT_FILTER = "a.action <> 'stage_cache' AND substr(a.action, 1, 6) <> 'merge_' AND a.action NOT IN ('auth_version_bump','auth_version_keep','revoke_previous','totp_step','reset')";

/** أسماء الكيانات في سجل المراجعة بالعربي — بتظهر في الشاتر لما الحدث بتاع مستند تابع (فاتورة/دفعة…) يظهر في شاتر الأب. */
const ENTITY_LABELS: Record<string, string> = {
  families: 'الأسرة', children: 'طفل', subscriptions: 'اشتراك', trials: 'تجربة', teachers: 'مدرس',
  invoices: 'فاتورة', invoice_drafts: 'مسودة فاتورة', payments: 'دفعة', credit_notes: 'إشعار دائن', lessons: 'حصة',
  users: 'مستخدم', user_sessions: 'جلسة دخول', password_reset_codes: 'كود استعادة', teacher_suspensions: 'تعليق مدرس',
};
export const auditEntityLabel = (entity: string): string | null => ENTITY_LABELS[entity] ?? null;
