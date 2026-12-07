// سجل إشعارات السيستم (جرس الإشعارات) — مصدر واحد للتصنيف والخطورة واللينك.
// التصنيف بيتحسب من مفتاح التكرار (dedupe_key) وقت القراءة، فتعديل القاعدة هنا بيسري على السجل القديم كمان.
// إشعار جديد = نوع جديد بيتكتب هنا بس (prefix ثابت في الكود)، والجرس والـ API بيلقطوه من غير أي تعديل تاني.

export type NotificationSeverity = 'critical' | 'warning' | 'info';
export type NotificationCategory = 'events' | 'cron' | 'jobs' | 'integrations' | 'privacy' | 'payments' | 'ledger' | 'business' | 'security' | 'system';
/** صفحة الواجهة اللي التنبيه بيفتحها (مفاتيح `Page` في src/web/access.ts). الواجهة بتعرض اللينك لو الدور يقدر يفتحها بس. */
export type NotificationLink = 'systemHealth' | 'settings' | 'billing' | 'ledgerReports' | 'fxSettings' | 'tasks';
/** نوع المستند اللي الإشعار بيتكلم عنه — الـ id بتاعه هو اللي بعد البادئة في مفتاح التكرار. */
export type NotificationDocumentKind = 'invoice' | 'payment';

export interface NotificationRule { prefix: string; category: NotificationCategory; severity: NotificationSeverity; link: NotificationLink; document?: NotificationDocumentKind }

/** الترتيب مهم: أول prefix بيطابق هو اللي بيكسب. */
export const NOTIFICATION_RULES: readonly NotificationRule[] = [
  { prefix: 'event_failed:', category: 'events', severity: 'critical', link: 'systemHealth' },
  { prefix: 'cron_outbox_failed:', category: 'events', severity: 'critical', link: 'systemHealth' },
  { prefix: 'cron_5m_failed:', category: 'cron', severity: 'critical', link: 'systemHealth' },
  { prefix: 'cron_daily_failed:', category: 'cron', severity: 'critical', link: 'systemHealth' },
  { prefix: 'cron_stale:', category: 'cron', severity: 'critical', link: 'systemHealth' },
  { prefix: 'job_failed:', category: 'jobs', severity: 'critical', link: 'systemHealth' },
  { prefix: 'job_item_failed:', category: 'jobs', severity: 'warning', link: 'systemHealth' },
  { prefix: 'respondio_webhook_rejected:', category: 'integrations', severity: 'critical', link: 'settings' },
  { prefix: 'email_failed:', category: 'integrations', severity: 'warning', link: 'settings' },
  { prefix: 'email_unconfirmed:', category: 'integrations', severity: 'warning', link: 'settings' },
  { prefix: 'meta_capi_failed:', category: 'integrations', severity: 'warning', link: 'settings' },
  { prefix: 'meta_audience_remove_', category: 'privacy', severity: 'critical', link: 'settings' },
  { prefix: 'meta_pending_remove_gave_up', category: 'privacy', severity: 'critical', link: 'settings' },
  { prefix: 'meta_audience_review_required:', category: 'privacy', severity: 'critical', link: 'settings' },
  { prefix: 'paylink_review:', category: 'payments', severity: 'warning', link: 'billing' },
  { prefix: 'paylinks_attention:', category: 'payments', severity: 'warning', link: 'billing' },
  { prefix: 'payment_without_journal:', category: 'ledger', severity: 'warning', link: 'ledgerReports' },
  { prefix: 'fx_rate:', category: 'ledger', severity: 'warning', link: 'fxSettings' },
  { prefix: 'approval_requested:', category: 'business', severity: 'warning', link: 'tasks' },
  { prefix: 'payment_reversed:', category: 'business', severity: 'warning', link: 'billing', document: 'payment' },
  { prefix: 'payment_refunded:', category: 'business', severity: 'warning', link: 'billing', document: 'payment' },
  { prefix: 'reconciliation_diff:', category: 'business', severity: 'warning', link: 'ledgerReports' },
  { prefix: 'treasury_issue:', category: 'business', severity: 'critical', link: 'ledgerReports' },
  { prefix: 'permission_changed:', category: 'business', severity: 'warning', link: 'settings' },
  { prefix: 'period_reopened:', category: 'business', severity: 'critical', link: 'ledgerReports' },
  { prefix: 'ledger_unposted:', category: 'business', severity: 'warning', link: 'ledgerReports' },
  { prefix: 'posting_failed:', category: 'business', severity: 'critical', link: 'ledgerReports' },
  { prefix: 'invoice_cancelled:', category: 'business', severity: 'warning', link: 'billing', document: 'invoice' },
  { prefix: 'invoice_amount_changed:', category: 'business', severity: 'warning', link: 'billing', document: 'invoice' },
  { prefix: 'family_stopped:', category: 'business', severity: 'warning', link: 'billing' },
  { prefix: 'attendance_expired_subscription:', category: 'business', severity: 'warning', link: 'billing' },
  { prefix: 'invoice_issue_failed:', category: 'business', severity: 'critical', link: 'billing' },
  { prefix: 'auto_renewal_failed:', category: 'business', severity: 'critical', link: 'billing' },
  { prefix: 'portal_login_flood:', category: 'security', severity: 'warning', link: 'settings' },
  { prefix: 'reset_code_flagged:', category: 'security', severity: 'critical', link: 'settings' },
];
/**
 * مفاتيح مش إشعارات للمالك: **إصدار** كود استعادة كلمة سر. حدث روتيني مالوش فعل مطلوب، مكانه سجل المراجعة بس
 * (قرار 7 ديسمبر). الاسترداد من نفس عنوان الشبكة مش داخل هنا — ده حالة أمنية حقيقية وبتفضل تنبيه.
 * أي نوع جديد مش عايز يظهر في المركز بيتضاف هنا، والقاعدة بتسري على السجل القديم كمان لأنها بتتطبق وقت القراءة.
 */
export const NOTIFICATION_EXCLUDED_PREFIXES: readonly string[] = ['reset_code_issued:'];
export const isNotifiable = (dedupeKey: string): boolean => !NOTIFICATION_EXCLUDED_PREFIXES.some(p => dedupeKey.startsWith(p));
/** نفس القاعدة في SQL على عمود dedupe_key (بيتمرر باسم الـ alias). مقارنة بادئة بالحرف، مش LIKE، عشان `_` مش wildcard. */
export const notificationScopeSql = (column: string): string =>
  NOTIFICATION_EXCLUDED_PREFIXES.map(p => `substr(${column}, 1, ${p.length}) <> '${p}'`).join(' AND ');

const FALLBACK: Omit<NotificationRule, 'prefix'> = { category: 'system', severity: 'warning', link: 'tasks' };

export function classifyNotification(dedupeKey: string): Omit<NotificationRule, 'prefix'> {
  const r = NOTIFICATION_RULES.find(rule => dedupeKey.startsWith(rule.prefix));
  return r ? { category: r.category, severity: r.severity, link: r.link } : FALLBACK;
}

/**
 * المستند اللي الإشعار بيتكلم عنه: القاعدة بتقول نوعه، والـ id هو اللي بعد البادئة في مفتاح التكرار.
 * الجرس بيستخدمه يفتح المستند نفسه (كشف حساب الأسرة) بدل ما يرمي المستخدم على أول الشاشة.
 * مفتاح من غير id = مفيش مستند (بيفتح الصفحة بس)، عشان ميبقاش فيه لينك ميت.
 */
export function notificationDocument(dedupeKey: string): { kind: NotificationDocumentKind; id: string } | null {
  const rule = NOTIFICATION_RULES.find(r => r.document !== undefined && dedupeKey.startsWith(r.prefix));
  if (!rule?.document) return null;
  const id = dedupeKey.slice(rule.prefix.length).trim();
  return id ? { kind: rule.document, id } : null;
}

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  events: 'طابور الأحداث', cron: 'المهام المجدولة', jobs: 'الشغل في الخلفية', integrations: 'الربط الخارجي',
  privacy: 'الخصوصية', payments: 'لينكات الدفع', ledger: 'الدفتر والصرف', business: 'مالية/أعمال', security: 'الأمان', system: 'السيستم',
};

export type NotificationCategoryFilter = NotificationCategory | 'all';
/** ترتيب فلتر المركز: «الكل» الأول، وبعده الأعمال والمال أولًا لأنها اللي بتتطلب فعل. */
export const NOTIFICATION_CATEGORY_FILTERS: readonly NotificationCategoryFilter[] = ['all', 'business', 'payments', 'ledger', 'security', 'events', 'cron', 'jobs', 'integrations', 'privacy', 'system'];
/**
 * نفس تصنيف القراءة، لكن كشرط SQL: التصنيف بيتحسب من بادئة dedupe_key، فبنبني نفس قاعدة NOTIFICATION_RULES.
 * «system» هو الافتراضي (أي مفتاح مش مطابق لأي قاعدة) عشان الفلتر ما يوريش تصنيف فاضي.
 */
export function categorySql(column: string, category: NotificationCategoryFilter): string | null {
  if (category === 'all') return null;
  const eq = (p: string) => `substr(${column}, 1, ${p.length}) = '${p}'`;
  if (category === 'system') return '(' + NOTIFICATION_RULES.map(r => `substr(${column}, 1, ${r.prefix.length}) <> '${r.prefix}'`).join(' AND ') + ')';
  const mine = NOTIFICATION_RULES.filter(r => r.category === category).map(r => eq(r.prefix));
  return mine.length ? '(' + mine.join(' OR ') + ')' : '0';
}

export const NOTIFICATION_SEVERITY_LABELS: Record<NotificationSeverity, string> = { critical: 'حرج', warning: 'تحذير', info: 'معلومة' };
export const SEVERITY_RANK: Record<NotificationSeverity, number> = { critical: 0, warning: 1, info: 2 };

/** أول سطر من عنوان مهمة التنبيه من غير عداد « (n)» في الآخر (العداد بقى occurrences). */
export function notificationTitle(raw: string): string {
  const first = raw.split('\n', 1)[0]!.trim();
  return (first.replace(/\s\(\d+\)$/, '') || first).slice(0, 1000);
}

/** حالة التنبيه من مهمة النظام بنفس المفتاح. «رجع تاني» = المهمة اتقفلت وبعدها التنبيه حصل تاني. */
export type NotificationState = 'open' | 'recurred' | 'closed';
export function notificationState(taskStatus: string | null, taskDeleted: boolean, taskUpdatedAt: string | null, lastAt: string): NotificationState {
  if (taskStatus === 'open' && !taskDeleted) return 'open';
  return taskUpdatedAt !== null && lastAt > taskUpdatedAt ? 'recurred' : 'closed';
}

/** شكل الرد على الواجهة — عقد واحد بين الـ API والجرس. */
export interface SystemNotification {
  id: string;
  title: string;
  category: NotificationCategory;
  severity: NotificationSeverity;
  link: NotificationLink;
  occurrences: number;
  first_at: string;
  last_at: string;
  state: NotificationState;
  unread: boolean;
  task_id: string | null;
  /** المستند اللي الإشعار عنه، بعد ما الـ API يتأكد إنه لسه موجود. null = مفيش مستند أو اتمسح. */
  document: { kind: NotificationDocumentKind; id: string; family_id: string | null } | null;
}
/** إشارة حية من صحة السيستم (مش متخزنة): بتختفي لوحدها لما المشكلة تتحل. */
export interface LiveSignal { key: 'cron_every5m' | 'cron_daily' | 'dead_events' | 'retrying_events' | 'failed_jobs'; title: string; severity: NotificationSeverity; count: number; link: NotificationLink }
export interface NotificationSummary { unread: number; unread_critical: number; live: LiveSignal[] }
export interface NotificationPage { items: SystemNotification[]; next_cursor: string | null }
export type NotificationFilter = 'all' | 'unread' | 'open';
export const NOTIFICATION_FILTERS: readonly NotificationFilter[] = ['all', 'unread', 'open'];
export const NOTIFICATION_PAGE_SIZE = 30;

/**
 * نص upsert الإشعار الوحيد. مصدر واحد للي بيكتب بـ batch (`worker/alerts.ts`) وبتاع الترانزاكشن (`tasks/system-alert.ts`).
 * ?1 id · ?2 dedupe_key · ?3 title · ?4 at · ?5 actor
 */
export const SYSTEM_NOTIFICATION_UPSERT = `INSERT INTO system_notifications (id, dedupe_key, title, occurrences, first_at, last_at, alerted_at, created_at, created_by, updated_at, updated_by)
  VALUES (?1, ?2, ?3, 1, ?4, ?4, ?4, ?4, ?5, ?4, ?5)
  ON CONFLICT (dedupe_key) DO UPDATE SET
    title = excluded.title,
    occurrences = system_notifications.occurrences + 1,
    last_at = max(system_notifications.last_at, excluded.last_at),
    alerted_at = CASE WHEN EXISTS (SELECT 1 FROM tasks t WHERE t.dedupe_key = excluded.dedupe_key AND t.status = 'open' AND t.deleted_at IS NULL)
      THEN system_notifications.alerted_at ELSE max(system_notifications.last_at, excluded.last_at) END,
    deleted_at = NULL,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by`;
