// سجل إشعارات السيستم (جرس الإشعارات) — مصدر واحد للتصنيف والخطورة واللينك.
// التصنيف بيتحسب من مفتاح التكرار (dedupe_key) وقت القراءة، فتعديل القاعدة هنا بيسري على السجل القديم كمان.
// إشعار جديد = نوع جديد بيتكتب هنا بس (prefix ثابت في الكود)، والجرس والـ API بيلقطوه من غير أي تعديل تاني.

export type NotificationSeverity = 'critical' | 'warning' | 'info';
export type NotificationCategory = 'events' | 'cron' | 'jobs' | 'integrations' | 'privacy' | 'payments' | 'ledger' | 'security' | 'system';
/** صفحة الواجهة اللي التنبيه بيفتحها (مفاتيح `Page` في src/web/access.ts). الواجهة بتعرض اللينك لو الدور يقدر يفتحها بس. */
export type NotificationLink = 'systemHealth' | 'settings' | 'billing' | 'ledgerReports' | 'fxSettings' | 'tasks';

export interface NotificationRule { prefix: string; category: NotificationCategory; severity: NotificationSeverity; link: NotificationLink }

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
  { prefix: 'portal_login_flood:', category: 'security', severity: 'warning', link: 'settings' },
];
/**
 * مفاتيح مش إشعارات للمالك: أكواد استعادة كلمة السر. دي حدث أمني بيتسجل في سجل المراجعة (ومهمة النظام بتاعته)،
 * ومش بتدخل مركز إشعارات المالك — ٢٨ كود من ٣٤ إشعار كانوا أكواد استعادة، فالجرد بيغرق في ضجيج مش محتاجه.
 * أي نوع جديد مش عايز يظهر في المركز بيتضاف هنا، والقاعدة بتسري على السجل القديم كمان لأنها بتتطبق وقت القراءة.
 */
export const NOTIFICATION_EXCLUDED_PREFIXES: readonly string[] = ['reset_code_issued:', 'reset_code_flagged:'];
export const isNotifiable = (dedupeKey: string): boolean => !NOTIFICATION_EXCLUDED_PREFIXES.some(p => dedupeKey.startsWith(p));
/** نفس القاعدة في SQL على عمود dedupe_key (بيتمرر باسم الـ alias). مقارنة بادئة بالحرف، مش LIKE، عشان `_` مش wildcard. */
export const notificationScopeSql = (column: string): string =>
  NOTIFICATION_EXCLUDED_PREFIXES.map(p => `substr(${column}, 1, ${p.length}) <> '${p}'`).join(' AND ');

const FALLBACK: Omit<NotificationRule, 'prefix'> = { category: 'system', severity: 'warning', link: 'tasks' };

export function classifyNotification(dedupeKey: string): Omit<NotificationRule, 'prefix'> {
  const r = NOTIFICATION_RULES.find(rule => dedupeKey.startsWith(rule.prefix));
  return r ? { category: r.category, severity: r.severity, link: r.link } : FALLBACK;
}

export const NOTIFICATION_CATEGORY_LABELS: Record<NotificationCategory, string> = {
  events: 'طابور الأحداث', cron: 'المهام المجدولة', jobs: 'الشغل في الخلفية', integrations: 'الربط الخارجي',
  privacy: 'الخصوصية', payments: 'لينكات الدفع', ledger: 'الدفتر والصرف', security: 'الأمان', system: 'السيستم',
};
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
}
/** إشارة حية من صحة السيستم (مش متخزنة): بتختفي لوحدها لما المشكلة تتحل. */
export interface LiveSignal { key: 'cron_every5m' | 'cron_daily' | 'dead_events' | 'retrying_events' | 'failed_jobs'; title: string; severity: NotificationSeverity; count: number; link: NotificationLink }
export interface NotificationSummary { unread: number; unread_critical: number; live: LiveSignal[] }
export interface NotificationPage { items: SystemNotification[]; next_cursor: string | null }
export type NotificationFilter = 'all' | 'unread' | 'open';
export const NOTIFICATION_FILTERS: readonly NotificationFilter[] = ['all', 'unread', 'open'];
export const NOTIFICATION_PAGE_SIZE = 30;
