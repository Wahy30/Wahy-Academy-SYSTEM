// عقد الـ API (CLAUDE.md §٤ قواعد التوسع ٣ و§١١ الدخول).
// قرار المالك: الـ API على نفس دومين الواجهة (same-origin /api) — مفيش CORS خالص.
import type { Role, Ulid } from './types';
import type { Permission, Scope } from './permissions';

/** كل الـ routes تحت البادئة دي. */
export const API_PREFIX = '/api';

/**
 * كوكي الجلسة. `__Host-` بيجبر Secure + Path=/ + من غير Domain (مربوط بنفس الأصل بالظبط).
 * الجلسة نفسها (user_sessions، الانتهاء، rate limit، 2FA) — مهمة ٢.
 */
export const SESSION_COOKIE = {
  name: '__Host-wahy_session',
  httpOnly: true,
  secure: true,
  sameSite: 'Lax',
  path: '/',
} as const;

/** الأدوات الخارجية (respond.io وغيره) بـ `Authorization: Bearer <api_token>` — مش كوكي. */
export const SERVICE_TOKEN_SCHEME = 'Bearer';

/** مين بيكلم الـ API. */
export type Principal =
  | { kind: 'user'; userId: Ulid; role: Role; /** الصلاحيات الفعلية (الافتراضي + تعديلات شاشة الصلاحيات) — بتتحمّل مع الجلسة */ grants?: Partial<Record<Permission, Scope>> }
  | { kind: 'service'; tokenId: Ulid; scopes: Permission[] };

/** اللي الـ RBAC middleware بيحطه في الـ context لكل طلب مسموح. */
export interface Authorization {
  principal: Principal;
  permission: Permission;
  scope: Scope;
}

/** شكل أي خطأ من الـ API. */
export const API_ERROR_CODES = [
  'unauthorized', // 401 — مفيش دخول
  'forbidden', // 403 — الدور مش مسموحله
  'csrf', // 403 — طلب كتابة من أصل تاني
  'not_found', // 404
  'unavailable', // 503 — مورد مشغول مؤقتًا (D1 overload)، الطلب مرفوض قبل أي كتابة
  'validation', // 400
  'conflict', // 409
  'rate_limited', // 429
  'internal', // 500
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** أسباب منظمة للخطأ عشان الواجهة تقدر تقول السبب وخطوة الإصلاح بالعربي بدل نص إنجليزي حر. */
export const API_ERROR_REASONS = [
  // 409 — تعارض
  'period_locked', 'period_changed', 'period_needs_reconciliation', 'period_has_open_issues', 'period_table_mismatch', 'period_has_draft_journals', 'source_has_unposted_entries',
  'record_changed', 'idempotency_key_reused', 'duplicate_record', 'insufficient_balance', 'amount_exceeds_due', 'allocation_total_mismatch', 'allocation_zero', 'allocation_exceeds_payment', 'paid_at_format', 'paid_at_future', 'refund_feature_disabled', 'refund_approval_unavailable', 'payment_already_allocated', 'refund_needs_credit_note', 'refund_credit_unavailable', 'ledger_source_switched_off', 'posting_date_invalid', 'invalid_state', 'rows_conflict', 'family_unavailable', 'invoice_void', 'invoice_fully_paid', 'already_accepted', 'payroll_exceeds_outstanding', 'read_failed', 'query_param_unsupported', 'invalid_limit', 'opt_out_evidence_too_short', 'booking_teacher_missing', 'booking_package_missing', 'booking_child_or_family_missing', 'import_session_expired', 'no_teacher_profile_linked', 'invoice_missing_on_write', 'invoice_not_allocatable', 'invoice_totals_invalid', 'family_missing_on_write', 'client_out_of_date', 'respondio_connection_unavailable', 'meta_connection_unavailable', 'paypal_connection_unavailable', 'import_staging_failed', 'concurrent_import_retry', 'totp_not_configured', 'phone_missing_country_code', 'expense_drafts_query_unsupported', 'price_missing', 'teacher_unavailable', 'teacher_at_capacity', 'teacher_inactive', 'teacher_not_linked', 'teacher_user_already_linked', 'teacher_rate_exists', 'teacher_suspended', 'teacher_outside_availability', 'teacher_availability_dst_gap', 'teacher_timezone_mismatch', 'family_disqualified', 'child_booking_conflict', 'report_already_sent', 'report_approved_immutable', 'report_already_approved', 'report_self_approval', 'report_missing_required', 'report_superseded', 'report_not_approved', 'report_approver_role', 'last_owner', 'paylink_state', 'totp_state', 'backup_state', 'record_gone', 'pause_hold_pending', 'lesson_state_blocks', 'lesson_not_started', 'lesson_started', 'resume_needs_reservation', 'conflict_already_resolved', 'trial_state_blocks', 'trial_not_started', 'reward_status_blocked', 'suggestion_not_found', 'referral_ask_not_allowed', 'broadcast_not_draft', 'broadcast_finished', 'draft_not_ready', 'teacher_already_inactive', 'sync_already_running', 'possible_duplicate', 'report_data_inconsistent', 'worker_locked', 'assistant_disabled', 'assistant_daily_limit', 'assistant_busy', 'sending_disabled', 'send_blocked', 'integration_not_configured', 'integration_setup_incomplete',
  // 403 — صلاحية واعتماد مزدوج
  'not_permitted', 'maker_checker', 'recorder_cannot_reverse', 'permission_locked',
  // 403 — الفاعل مش من اللي ليهم حق كتابة المصروف (تريجر 0188)، لازم يقول مين المسموح له
  'expense_writer_not_permitted',
  // 401/409/429 — رابط دخول بوابة الأهل (كل سبب برسالته، مش «الرابط منتهي» لكل حاجة)
  'link_invalid', 'link_expired', 'link_used', 'link_superseded', 'too_many_attempts', 'invalid_code',
  // 400 — تحقق
  'field_required', 'field_too_long', 'field_invalid_format', 'currency_mismatch', 'field_unknown', 'filter_unsupported', 'too_many_matches', 'phone_in_note', 'payment_not_found', 'wrong_password',
  // ٨ ديسمبر ٢٠٢٦ (قرار المالك): حارس جسم الطلب كان بيرجّع نص واحد مجمّع لكل الحالات دي.
  'body_too_large', 'body_empty', 'content_length_invalid', 'media_type_unsupported', 'body_not_json',
  // 7 ديسمبر 2026 (ميوس): توكن التحديث الناقص مالوش سبب خاص، فكان بيتقال «الصفحة مش متزامنة مع النظام» —
  // نص واجهة مش دقيق لمستدعي API. سبب مستقل بيسمّي الخانة والخطوة.
  'expected_updated_at_required',
  // 500 — خطأ غير متوقع
  'unexpected',
  // نصوص موحّدة للعميل (7 ديسمبر 2026): نفس المعنى كان متكرر بصيغ مختلفة في المكوّنات
  'result_uncertain', 'insecure_context', 'section_unavailable',
  // قاعدة عمل مش صيغة: الخصم تعدّى السقف المسموح (7 ديسمبر 2026، ملاحظة المختبر)
  'discount_over_cap',
  // ٨ ديسمبر ٢٠٢٦: قرارات الأب — الكارت المدموج يوجّه للكارت الجديد، وتاريخ الموافقة ماضي بس (القاعدة على السيرفر).
  'family_merged', 'consent_date_in_future',
  // ٨ ديسمبر ٢٠٢٦: بوابة الأهل — البوابة نفسها والمفاتيح اللي بتفتحها.
  'portal_unavailable', 'portal_sign_in_again', 'staging_only', 'staging_family_missing', 'email_invalid',
  // ٨ ديسمبر ٢٠٢٦: الدخول — كل سبب بيتفرّق عن التاني بدل سبب واحد للقفل أو للجلسة.
  'invalid_credentials', 'account_locked', 'totp_code_invalid', 'totp_code_used', 'sign_in_again', 'not_found',
  // ٨ ديسمبر ٢٠٢٦: core/api — معطيات الطلب والحدود وحساب المالك.
  'value_out_of_range', 'owner_requires_human', 'query_invalid',
  // ٨ ديسمبر ٢٠٢٦: families/service — الترشيح والمكافآت.
  'referral_cycle', 'reward_self_approval',
  // ٨ ديسمبر ٢٠٢٦: conversations و email و reports (قرار المالك).
  'webhook_signature_invalid', 'spend_source_invalid', 'result_too_large', 'report_role_unavailable',
  // ٩ ديسمبر ٢٠٢٦ (D4): كل شرط tx.assert في مسار إنشاء الاشتراك ليه سببه — قبل كده أي شرط بيرمي
  // «البيانات اتغيّرت من وقت ما فتحت الصفحة» والموظف مش عارف يصلّح إيه، والتشخيص كان تخمين.
  'price_not_current', 'family_not_canonical', 'child_not_in_family',
  'teacher_schedule_clash', 'teacher_schedule_clash_dst', 'schedule_slots_overlap', 'teacher_trial_or_lesson_clash', 'child_trial_or_lesson_clash', 'family_anonymized', 'teacher_not_bookable',
  'teacher_availability_changed', 'teacher_reservations_changed', 'child_reservations_changed',
  'teacher_trials_changed', 'teacher_lessons_changed', 'child_trials_changed', 'child_lessons_changed',
  'teacher_capacity_changed', 'teacher_capacity_limit_changed',
  'teacher_trial_clash', 'teacher_lesson_clash', 'child_trial_clash', 'child_lesson_clash',
  'lesson_conflict_changed', 'subscription_changed', 'lessons_changed',
  // ٩ ديسمبر ٢٠٢٦ (D4): التوليد الصارم عند الإنشاء — كل تعارض ليه كوده (كان 14 من 15 موقع BookingError معاه publicReason).
  'teacher_busy', 'child_busy', 'both_busy',
  // ٩ ديسمبر ٢٠٢٦ (D4 — مراجعة قاموس الأسباب، توجيه الأب): paylink_state كان سبب واحد لخمس حالات مختلفة،
  // وperiod_needs_reconciliation كان بيقول «خلّص البنود المعلقة» في سباق حفظ كمان. الكودين القديمين باقيين
  // في العقد للتوافق ومبتترميش، وكل حالة بقى ليها كودها ونصها.
  'paylink_not_configured', 'paylink_invoice_not_eligible', 'paylink_already_open', 'period_state_changed',
  // وقايمة معرّفات أطول من المسموح كانوا بياخدوا كود ونص مش بيوصفوا حالتهم.
  // ٩ ديسمبر ٢٠٢٦ (D4 — شروط الـcommit في billing): كل شرط كان بيرجع record_changed بنص «حد تاني عدّل السجل»،
  // والموظف مش عارف إيه اللي اختلف. كل شيء ليه كوده، والنص واحد بقالب واحد.
  'invoice_changed', 'invoice_draft_changed', 'credit_note_changed', 'credit_lot_changed', 'payment_changed',
  'refund_changed', 'expense_changed', 'payroll_changed', 'staff_payroll_changed', 'exchange_rate_changed',
  'fx_settings_changed', 'settings_changed', 'price_changed', 'department_changed', 'ledger_account_changed',
  'ad_spend_changed', 'payment_request_changed', 'actor_changed', 'ledger_entry_changed', 'rejection_reason_changed',
] as const;
export type ApiErrorReason = (typeof API_ERROR_REASONS)[number];

/** أعداد السجلات المتأثرة بالمنع — حقل مستقل في الجسم، والنص العربي بيتولّد منها في reason-text (قرار المالك 6 ديسمبر).
 *  الرقم عمره ما بيتكتب بإيد جوه جملة: السيرفر بيبعته هنا، والصياغة العربية بتتركّب في مكان واحد. */
export interface ApiErrorCounts {
  trials?: number;
  lessons?: number;
  schedules?: number;
  subscriptions?: number;
}

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; reason?: ApiErrorReason; field?: string; details?: Record<string, string>; rows?: number[]; counts?: ApiErrorCounts };
}

export const API_ERROR_STATUS: Record<ApiErrorCode, 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503> = {
  unauthorized: 401,
  forbidden: 403,
  csrf: 403,
  not_found: 404,
  validation: 400,
  conflict: 409,
  rate_limited: 429,
  unavailable: 503,
  internal: 500,
};

/** ترميه من أي handler والـ app بيحوله للشكل الموحد. */
export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string = code,
    /** سبب منظم بتفهمه الواجهة (اختياري؛ الرسالة النصية للسجلات والتصحيح بس). */
    readonly reasonCode?: ApiErrorReason,
    /** اسم الحقل اللي فشل التحقق (لرسائل 400). */
    readonly field?: string,
    /** بيانات منظمة إضافية للواجهة (مثال: معرّف المستند الموجود اللي بيمنع العملية) — نصوص بس، مفيش أسرار. */
    readonly details?: Record<string, string>,
    /** أرقام الصفوف اللي محتاجة إعادة (استيراد) — حقل مستقل في الجسم، مش نص. */
    readonly rows?: number[],
    /** أعداد السجلات المتأثرة (تجارب/حصص/مواعيد/اشتراكات) — حقل مستقل، والنص العربي بيتولّد منها. */
    readonly counts?: ApiErrorCounts,
  ) {
    super(message);
    // كل خطأ داخلي بيحمل سبب «غير متوقع» تلقائيًا، فالواجهة تعرض النص الخامس بدل الرسالة العامة.
    this.reasonCode = reasonCode ?? (code === 'internal' ? 'unexpected' : undefined);
  }
}
