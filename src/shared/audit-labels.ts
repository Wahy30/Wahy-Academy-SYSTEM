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
  // طلب أحمد ٧ ديسمبر ٢٠٢٦: كل إجراء على كيانات الساتر ليه سطر مفهوم — مفيش «تحديث على السجل».
  return_to_draft: 'رجعت لمسودة', reissue: 'اتعملت مسودة بديلة', credit_application: 'اتطبّق عليها رصيد دائن',
  payment_reversal: 'اتعكست دفعة', reconciliation_accept: 'اتقبل بند المطابقة', recompute: 'اتعاد حساب المطابقة',
  change_close: 'اتقفل التغيير', generate_lessons: 'اتولدت الحصص', default_join_url: 'اتغيّر لينك الحصة الافتراضي',
  emergency_suspend: 'اتوقف طارئ', lift: 'اتشال الإيقاف', attendance: 'اتسجل الحضور', group: 'اتجمعت',
  offer: 'اتعرض', report: 'اتكتب التقرير', reschedule: 'اتأجلت', opt_out: 'اتوقف عن الرسائل',
  ads_opt_out: 'اتوقف عن الإعلانات', merged_into: 'اتدمجت في أسرة تانية', priority_suggested: 'اتقترحت الأولوية',
  redact_related: 'اتخفى', revise: 'اتعدّل', configure: 'اتضبط', upload: 'اترفع',
  // المجموعة الأولى من الأنواع الجديدة (٨ ديسمبر ٢٠٢٦): مهام، أرقام أسرة، لينكات دفع
  complete: 'اتقفلت', unset_primary: 'اتشال كرقم أساسي',
  cancel_retry: 'اتعادت محاولة الإلغاء', force_close: 'اتقفلت قسرًا', opened: 'اتفتح',
  paid: 'اتدفع', failed: 'فشل', external: 'اتعالج خارجيًا', auto_cancel: 'اتلغى تلقائيًا',
  link_family: 'اتربط بأسرة', opt_out_block: 'اتمنع (الأسرة مش عايزة رسائل)',
  // سطر مجمّع على الأسرة بعدد مهامها (قرار ٨ ديسمبر ٢٠٢٦): الفعل حصل على الأسرة، مش على مهمة واحدة
  tasks_completed: 'اتقفلت مهام', tasks_cancelled: 'اتلغت مهام',
  merge_import_refs: 'اتنقلت صفوف الاستيراد', erase_import_rows: 'اتخفى صفوف الاستيراد',
};
export const auditActionText = (action: string): string => LABELS[action] ?? 'تحديث على السجل';

/**
 * أكشنات داخلية مش أحداث أعمال: كتابة كاش المرحلة (`stage_cache`) وتفاصيل الدمج الفرعية (`merge_*`).
 * بتفضل في سجل المراجعة زي ما هي، بس مش بتتحول لسطر في الشاتر — وإلا الشاتر يبقى ضجيج.
 */
// `merge_import_refs` مستثنى: بقى حدث أعمال مجمّع على الأسرة (نقل صفوف الاستيراد)، مش تفصيلة دمج فرعية.
export const isChatterNoise = (action: string): boolean => action === 'stage_cache' || (action.startsWith('merge_') && action !== 'merge_import_refs') || SECURITY_NOISE.has(action);
/** أحداث أمنية داخلية: نسخ إصدار الجلسة، فحص كود، وتصفير عدّاد المحاولات — كتابة تقنية مش حدث بيتقرأ. */
const SECURITY_NOISE = new Set(['auth_version_bump', 'auth_version_keep', 'revoke_previous', 'totp_step', 'reset']);
/** نفس القاعدة في SQL، لعمود `a.action` في audit_log. */
export const CHATTER_AUDIT_FILTER = "a.action <> 'stage_cache' AND NOT (substr(a.action, 1, 6) = 'merge_' AND a.action <> 'merge_import_refs') AND a.action NOT IN ('auth_version_bump','auth_version_keep','revoke_previous','totp_step','reset')";

/** أسماء الكيانات في سجل المراجعة بالعربي — بتظهر في الشاتر لما الحدث بتاع مستند تابع (فاتورة/دفعة…) يظهر في شاتر الأب. */
const ENTITY_LABELS: Record<string, string> = {
  families: 'الأسرة', children: 'طفل', subscriptions: 'اشتراك', trials: 'تجربة', teachers: 'مدرس',
  invoices: 'فاتورة', invoice_drafts: 'مسودة فاتورة', payments: 'دفعة', credit_notes: 'إشعار دائن', lessons: 'حصة',
  users: 'مستخدم', user_sessions: 'جلسة دخول', password_reset_codes: 'كود استعادة', teacher_suspensions: 'تعليق مدرس',
};
export const auditEntityLabel = (entity: string): string | null => ENTITY_LABELS[entity] ?? null;
