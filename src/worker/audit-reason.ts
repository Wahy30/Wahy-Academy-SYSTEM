// استخراج «السبب المقروء» لعمود audit_log.reason (0136) — مصدر واحد لثلاث حاجات: كتابة السطر الجديد (auditStatement)،
// تعبئة الصفوف القديمة في الميجريشن (نفس المفاتيح والأولويات، مترجمة SQL حرفيًا)، وإعادة الحساب بعد الإخفاء (audit-redaction).
// الاختيار حسب entity/action من جرد دوت round72 — مش ترتيب مفاتيح عام، عشان منختارش سبب حالة قديمة مكان سبب الحدث.
// القواعد: قيم JSON نصية بس، غير فارغة بعد التهذيب، و«[REDACTED]» بتترفض صراحة (علامة إخفاء مش سبب).
// نصوص حرة ممكن تكون شخصية (stop_note, pause_note, reversal_reason, reason_requested, backfill_reason) مش بتتنسخ —
// بيتحفظ المفتاح المرمّز، والاستثناء الوحيد reason_text بتاع الرجوع لمسودة لأنه مكتوب أصلًا للعرض (شرط المالك في الموافقة).

const MAP: Record<string, readonly string[]> = {
  'invoices/void': ['after.reason_text', 'after.reason_code'],
  'invoices/return_to_draft': ['after.reason_text', 'after.reason_code'],
  'invoices/reissue': ['after.reason_text', 'after.reason_code'],
  'payment_requests/reject': ['after.reason_code'],
  'payment_reversals/create': ['after.reason_code'],
  'refunds/create': ['after.reason_code'],
  'refund_approvals/create': ['after.reason_code'],
  'refund_approval_cancellations/create': ['after.reason'],
  'refund_cancellations/create': ['after.reason'],
  'refund_posting_deferrals/create': ['after.reason_code'],
  'subscriptions/change_close': ['after.stop_reason_key', 'before.stop_reason_key'],
  'subscriptions/stop': ['after.stop_reason_key'],
  'subscriptions/create': ['after.capacity_override_reason_key'],
  'period_lock_actions/reopen': ['after.reason'],
  'ledger_backfill/create': ['after.reason'],
  'ad_spend_entries/base': ['after.reason_code'],
  'ad_spend_entries/adjustment': ['after.reason_code'],
  'ad_spend_postings/post': ['after.reason_code'],
  'ad_spend_postings/defer': ['after.reason_code'],
  'expense_history/draft': ['after.reason_code'],
  'expense_history/cancelled': ['after.reason_code'],
  'expense_history/confirmed': ['after.reason_code'],
  'expense_history/voided': ['after.reason_code'],
  'payroll_history/draft': ['after.reason_code'],
  'payroll_history/cancelled': ['after.reason_code'],
  'payroll_history/confirmed': ['after.reason_code'],
  'payroll_history/voided': ['after.reason_code'],
  'staff_payroll_history/draft': ['after.reason_code'],
  'staff_payroll_history/cancelled': ['after.reason_code'],
  'stage_history/create': ['after.reason_key'],
  'families/stage_cache': ['after.lost_reason_key', 'after.disqualify_reason_key'],
  'lesson_conflicts/reopen': ['after.reason_key'],
  'lesson_conflicts/create': ['after.reason_key'],
  'notification_queue/cancelled': ['after.reason_code', 'after.failure_reason', 'after.skip_reason'],
  'notification_queue/dead_letter': ['after.reason_code', 'after.failure_reason', 'after.skip_reason'],
};

const REDACTED = '[REDACTED]';

const dig = (doc: unknown, key: string): unknown =>
  doc && typeof doc === 'object' && !Array.isArray(doc) ? (doc as Record<string, unknown>)[key] : undefined;

/** السبب المقروء للحدث، أو null لو مفيش سبب مسجل بصيغة صالحة. مفاتيح MAP بصيغة "after.<key>" أو "before.<key>". */
export function auditReason(entity: string, action: string, before: unknown, after: unknown): string | null {
  const keys = MAP[entity + '/' + action];
  if (!keys) return null;
  for (const k of keys) {
    const dot = k.indexOf('.');
    const v = dig(k.slice(0, dot) === 'after' ? after : before, k.slice(dot + 1));
    if (typeof v !== 'string') continue;
    const t = v.trim();
    if (!t || t === REDACTED) continue;
    return t;
  }
  return null;
}
