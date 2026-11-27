// سجل الخصوصية — مصدر واحد لتصنيف كل عمود في الجداول اللي فيها بيانات أسرة (CLAUDE.md §٤ «شكل كل وحدة»).
// أسماء أعمدة بس — مفيش أي بيانات هنا.
//
// القاعدة (بيفرضها test/privacy-registry.test.ts):
// - أي جدول فيه عمود family_id أو *_family_id لازم يبقى هنا، وكل عمود فيه متصنف personal أو other.
// - كل عمود personal بيتمسح بالإخفاء (لقيمة `cleared`) على الكارت وكل الكروت اللي اتدمجت فيه،
//   ولو `guarded` ← trigger بيرفض كتابته بقيمة حقيقية على كارت متخفي.
// - أسماء الأعمدة الشخصية بتدخل تلقائي في PERSONAL_FIELDS (منع البيانات الشخصية في الأحداث والـ jobs + إخفاء الـ audit).
// عمود جديد = سطر هنا + (لو guarded) trigger في migration جديدة — والتيست بيفشل لو نسيت أي واحد.

export type Cleared = 'null' | 'redacted';
export interface PersonalColumn {
  cleared: Cleared;
  /** trigger في الـ DB بيرفض قيمة حقيقية على كارت متخفي. false = لسه مش محمي (مع سبب في التعليق). */
  guarded: boolean;
}
/**
 * صاحب البيانات الشخصية في الجدول:
 * - family (الافتراضي): بيتمسح بإخفاء هوية الأسرة على الكارت وكل الكروت اللي اتدمجت فيه (التيستات المولّدة).
 * - teacher: بيانات المدرس نفسه (مهمة ٥). مفيش إخفاء هوية لمدرس لسه — TODO(قرار المالك): لو اتطلب مسح بيانات مدرس.
 */
export type PrivacySubject = 'family' | 'teacher';
export interface TablePrivacy {
  /** الوحدة اللي بتكتب في الجدول (الكاتب الوحيد). */
  owner: string;
  subject?: PrivacySubject;
  personal: Record<string, PersonalColumn>;
  /** باقي الأعمدة — مش شخصية (مفاتيح، تواريخ، أرقام مجمعة، cache). */
  other: readonly string[];
  /** append-only (trigger بيرفض أي تعديل غير المسح) — التيست المولّد بيقبل رسالة append-only كرفض. */
  appendOnly?: boolean;
}

const BASE = ['id', 'created_at', 'created_by', 'updated_at', 'deleted_at'] as const;
const N: PersonalColumn = { cleared: 'null', guarded: true };
const R: PersonalColumn = { cleared: 'redacted', guarded: true };

export const PRIVACY_REGISTRY: Record<string, TablePrivacy> = {
  // Billing A: no free text or raw payment references; retain financial facts on erasure.
  invoices: { owner: 'billing', personal: {}, other: [...BASE, 'family_id', 'period_start', 'period_end', 'due_date', 'currency', 'subtotal', 'discount_total', 'total', 'status'] },
  invoice_lines: { owner: 'billing', personal: {}, other: [...BASE, 'invoice_id', 'subscription_id', 'currency', 'amount', 'discount_amount'] },
  payments: { owner: 'billing', personal: {}, other: [...BASE, 'family_id', 'kind', 'amount', 'currency', 'paid_at', 'idempotency_key_hash', 'request_hash', 'txn_ref_hash'] },
  payment_allocations: { owner: 'billing', personal: {}, other: [...BASE, 'payment_id', 'invoice_id', 'currency', 'amount', 'invoice_status_after'] },
  payment_requests: { owner: 'billing', personal: { reason_note: N }, other: [...BASE, 'family_id', 'amount', 'currency', 'paid_at', 'idempotency_key_hash', 'request_hash', 'txn_ref_hash', 'status', 'decided_by', 'decided_at', 'reason_code', 'confirmed_payment_id'] },
  family_satisfaction_followups: { owner:'assistant', personal:{satisfaction_followup_subscription_key:N,satisfaction_followup_start_date:N,satisfaction_followup_days:N,satisfaction_followup_due_date:N,satisfaction_followup_cairo_day:N}, other:[...BASE,'family_id','satisfaction_followup_status','satisfaction_followup_reviewed_at','satisfaction_followup_reviewed_by'] },
  family_absence_warnings: { owner:'assistant', personal:{absence_warning_subscription_key:N,absence_warning_threshold:N,absence_warning_as_of:N,absence_warning_streak_end:N,absence_warning_conflict_at:N}, other:[...BASE,'family_id','absence_warning_status','absence_warning_reviewed_at','absence_warning_reviewed_by'] },
  family_reschedule_warnings: { owner:'assistant', personal:{reschedule_warning_threshold:N,reschedule_warning_window_days:N,reschedule_warning_as_of:N}, other:[...BASE,'family_id','reschedule_warning_status','reschedule_warning_reviewed_by','reschedule_warning_reviewed_at'] },
  assistant_priority_history: { owner:'assistant', appendOnly:true, personal:{}, other:[...BASE,'priority_fixture_key','priority_revision','priority_version','priority_engine_key','priority_policy_json','priority_outcome','priority_reason_key','priority_score','priority_value','priority_action','priority_status','priority_creator_id','priority_actor_id','priority_actor_role','priority_day','priority_valid_until','priority_retain_until'] },
  assistant_weekly_fixtures: { owner:'assistant', appendOnly:true, personal:{}, other:[...BASE,'weekly_start','weekly_end','weekly_catalog_key'] },
  assistant_weekly_release_ledger: { owner:'assistant', appendOnly:true, personal:{}, other:[...BASE,'weekly_start','weekly_floor','weekly_new','weekly_qualified','weekly_booked','weekly_attended','weekly_subscribed','weekly_stopped'] },
  assistant_weekly_summary_history: { owner:'assistant', appendOnly:true, personal:{}, other:[...BASE,'weekly_start','weekly_revision','weekly_version','weekly_language','weekly_action','weekly_status','weekly_creator_id','weekly_actor_id','weekly_actor_role','weekly_day','weekly_expires_at'] },
  assistant_draft_history: { owner:'assistant', appendOnly:true, personal:{}, other:[...BASE,'assistant_draft_id','assistant_revision','assistant_version','assistant_action','assistant_status','assistant_engine_key','assistant_signal_key','assistant_language_key','assistant_style_key','assistant_creator_id','assistant_actor_id','assistant_actor_role','assistant_day','assistant_expires_at'] },
  ad_analytics_dimensions: { owner:'meta', personal:{}, other:[...BASE,'analytics_fixture_key','analytics_account','analytics_campaign_key','analytics_adset_key','analytics_ad_key','analytics_platform_key','analytics_objective_key','analytics_business_key','analytics_currency'] },
  ad_analytics_fixture_monthly: { owner:'meta', personal:{}, other:[...BASE,'analytics_dimension_id','analytics_fixture_key','analytics_month','analytics_currency','analytics_academy_families','analytics_qualified','analytics_trial_booked','analytics_trial_attended','analytics_new_subscribers','analytics_first_paid','analytics_first_revenue_minor','analytics_empty','analytics_out_of_market','analytics_price_objection'] },
  ad_spend_daily: { owner: 'meta', personal: {}, other: [...BASE, 'date', 'account', 'campaign_id', 'adset_id', 'ad_id', 'spend', 'spend_charged', 'currency', 'egp_per_usd', 'impressions', 'conversations', 'leads'] },
  import_teacher_rows: { owner: 'teachers', subject: 'teacher', personal: { name: { cleared: 'null', guarded: false } }, other: [...BASE, 'import_id', 'row_number', 'job_id', 'status', 'reason_key', 'teacher_id', 'user_id', 'gender', 'subjects', 'languages', 'max_weekly_minutes', 'active'] },
  import_family_rows: { owner: 'families', personal: { parent_name: N, email: N, next_step: N, phone_e164: N, phone2_e164: N, phone3_e164: N, phone4_e164: N, phone5_e164: N }, other: [...BASE, 'import_id', 'row_number', 'job_id', 'status', 'reason_key', 'family_id', 'assignee_id', 'source_key', 'next_step_at', 'timezone'] },
  import_child_rows: { owner: 'families', personal: { name: N }, other: [...BASE, 'import_id', 'row_number', 'job_id', 'status', 'reason_key', 'family_id', 'child_id', 'family_row_number', 'birth_year', 'level_key', 'goal_key', 'teacher_gender_pref'] },
  import_subscription_rows: { owner: 'subscriptions', personal: {}, other: [...BASE, 'import_id', 'row_number', 'job_id', 'status', 'reason_key', 'family_id', 'child_id', 'teacher_id', 'package_id', 'subscription_id', 'agreed_amount', 'currency', 'start_date', 'schedule_tz', 'schedules_json'] },
  families: {
    owner: 'families',
    personal: { parent_name: N, email: N, state_city: N, notes: N, next_step: R, priority_suggested_reason: N },
    other: [
      ...BASE, 'country', 'timezone', 'timezone_source', 'language', 'source_key', 'stage_key', 'stage_cached_at', 'priority',
      'priority_suggested', 'priority_suggested_at', 'next_step_at', 'assignee_id', 'lost_reason_key', 'disqualify_reason_key',
      'out_of_market', 'contact_opt_out', 'contact_opt_out_at', 'merged_into_id', 'anonymized_at',
    ],
  },
  family_contacts: {
    owner: 'families',
    personal: { phone_e164: N },
    other: [...BASE, 'family_id', 'relation', 'is_primary', 'has_whatsapp'],
  },
  children: {
    owner: 'families',
    personal: { name: R, notes: N },
    other: [...BASE, 'family_id', 'birth_year', 'age_at', 'age_recorded_at', 'level_key', 'goal_key', 'teacher_gender_pref'],
  },
  qualification_answers: {
    owner: 'families',
    personal: { answer: R },
    other: [...BASE, 'family_id', 'question_key', 'answered_at'],
  },
  family_objections: {
    owner: 'families',
    personal: { note: N },
    other: [...BASE, 'family_id', 'objection_key', 'at'],
  },
  ads_attribution: {
    owner: 'families',
    personal: { ctwa_clid: N },
    other: [
      ...BASE, 'family_id', 'preapproved_id', 'campaign_id', 'campaign_name', 'adset_id', 'adset_name', 'ad_id', 'ad_name',
      'platform', 'placement', 'ad_account', 'clicked_at', 'touch',
    ],
  },
  referrals: {
    owner: 'families',
    personal: {},
    other: [...BASE, 'referrer_family_id', 'referred_family_id', 'reward_status', 'reward_value', 'reward_currency', 'approved_by', 'approved_at'],
  },
  stage_history: {
    // الانتقالات نفسها (المفاتيح والتواريخ) بتفضل للتقارير؛ الملاحظة الحرة بس هي اللي بتتمسح (migration 0008 + 0011).
    owner: 'pipeline',
    personal: { note: N },
    other: [...BASE, 'family_id', 'from_stage_key', 'to_stage_key', 'reason_key', 'at', 'by_user_id', 'actor', 'prev_id', 'merged_from_family_id'],
    appendOnly: true,
  },
  tasks: {
    // مهمة ٦: نواة وحدة tasks بقت صاحبته — الإخفاء بيمسح العنوان ويلغي المفتوح (handler + redactRelated)، وtrigger 0015.
    owner: 'tasks',
    personal: { title: R },
    other: [...BASE, 'scope', 'family_id', 'subscription_id', 'teacher_id', 'type_key', 'due_at', 'assignee_id', 'status', 'template_id', 'dedupe_key'],
  },
  notification_queue: { owner: 'tasks', personal: {}, other: [...BASE, 'family_id', 'trial_id', 'kind', 'channel', 'template_key', 'language', 'dedupe_key', 'scheduled_at', 'expires_at', 'status', 'attempts', 'next_attempt_at', 'lease_until', 'lease_token', 'external_id', 'last_error_code'] },
  trials: {
    // مهمة ٦. فيه family_id و teacher_id: subject = family (خطة المدرس النص الحر بتتمسح بإخفاء الأسرة — trigger 0014).
    // TODO(backlog: registry بأكتر من subject): يبان في إخفاء المدرس لما يتبني (المواعيد والحالات بتفضل للأجور والتقارير).
    owner: 'trials',
    personal: { report_plan: R },
    other: [
      ...BASE, 'child_id', 'family_id', 'teacher_id', 'starts_at', 'duration_min', 'status', 'rescheduled_from_id',
      'group_link_sent_at', 'group_joined_at', 'report_level', 'report_lessons_per_week', 'report_submitted_at', 'offer_sent_at',
    ],
  },
  // ===== مهمة ٧ — الاشتراكات والحصص (subject: family — الدفع والدمج على مستوى الأسرة).
  // TODO(backlog: registry بأكتر من subject): فيهم teacher_id كمان — يبانوا في إخفاء المدرس لما يتبني (المواعيد والحالات بتفضل للأجور).
  subscriptions: {
    // ملاحظة الإيقاف/الإيقاف المؤقت الاختيارية نص حر ← شخصي (trigger 0017).
    owner: 'subscriptions',
    personal: { stop_note: R, pause_note: R },
    other: [
      ...BASE, 'child_id', 'family_id', 'teacher_id', 'package_id', 'price_list_id', 'agreed_amount', 'currency', 'source', 'status', 'start_date',
      'end_date', 'paused_at', 'pause_return_date', 'pause_id', 'pause_hold_until', 'pause_warning_on', 'pause_warned_at', 'pause_released_on', 'stop_reason_key', 'replaces_subscription_id', 'schedule_tz', 'lessons_generated_until',
    ],
  },
  progress_reports: { owner: 'subscriptions', personal: {}, other: [...BASE,'subscription_id','family_id','child_id','teacher_id','month','current_version','revision','status','submitted_at','reviewed_at','reviewed_by','sent_to_parent_at','sent_by'] },
  progress_report_versions: { owner: 'subscriptions', appendOnly: true, personal: { memorized_from:N,memorized_to:N,report_level_key:N,rating:N,surah_completed:N,teacher_notes:N }, other: [...BASE,'report_id','subscription_id','family_id','month','version','correction_reason_key'] },
  referral_asks: { owner: 'families', personal: { referral_trigger_key:N,referral_trigger_ref_id:N,referral_report_version:N,referral_outcome:N }, other: [...BASE,'family_id','status','asked_at','asked_by','referral_delivery_kind','revision'] },
  referral_contact_preferences: { owner: 'families', personal: { referral_consent_state:N,referral_consent_method:N }, other: [...BASE,'family_id','recorded_at','recorded_by','revision'] },
  audience_contact_preferences: { owner:'families', appendOnly:true, personal:{audience_consent_state:N,audience_consent_method:N,audience_consent_evidence_ref:N}, other:[...BASE,'family_id','audience_purpose_key','audience_revision','audience_recorded_at','audience_recorded_by','audience_withdrawn_at','audience_withdrawn_by'] },
  segments: { owner:'conversations', personal:{}, other:[...BASE,'audience_segment_key','audience_filter_key','audience_filter_value','audience_revision'] },
  testimonial_consents: { owner: 'families', appendOnly: true, personal: { testimonial_scope_key:N,testimonial_quote_text:N,testimonial_evidence_ref:N,testimonial_method:N }, other: [...BASE,'family_id','child_id','consent_given_at','recorded_by','withdrawn_at','withdrawn_by','revision'] },
  lesson_conflicts: {
    // تضارب التوليد (M-03): ملاحظة الحل نص حر ← شخصي (trigger 0017).
    owner: 'subscriptions',
    personal: { note: R },
    other: [
      ...BASE, 'subscription_id', 'family_id', 'schedule_id', 'local_date', 'teacher_id', 'starts_at', 'duration_min', 'reason_key', 'status',
      'opened_at', 'resolution_key', 'resolved_lesson_id', 'resolved_at', 'resolved_by',
    ],
  },
  lessons: {
    // ملاحظة الحصة نص حر ← شخصي (بتتمسح بإخفاء الأسرة — trigger 0016).
    owner: 'subscriptions',
    personal: { note: R },
    other: [
      ...BASE, 'subscription_id', 'family_id', 'schedule_id', 'local_date', 'teacher_id', 'starts_at', 'duration_min', 'status', 'changed_by_party',
      'rescheduled_to_id', 'makeup_of_id',
    ],
  },
  // ===== مهمة ٥ — المدرسين (subject: teacher). مفيش مرجع لأسرة، فمفيش دمج ولا إخفاء أسرة هنا.
  // `guarded: false` لأن مفيش إخفاء هوية لمدرس لسه (مفيش trigger يتحط).
  teachers: {
    owner: 'teachers',
    subject: 'teacher',
    personal: { name: { cleared: 'redacted', guarded: false } },
    other: [...BASE, 'user_id', 'gender', 'subjects', 'languages', 'max_weekly_minutes', 'active'],
  },
  teacher_availability: {
    owner: 'teachers',
    subject: 'teacher',
    personal: {},
    other: [...BASE, 'teacher_id', 'weekday', 'start_local', 'end_local', 'tz'],
  },
  teacher_suspensions: {
    // H-03: سجل تعليق الطوارئ على الحساب (append-only) — مفيش نص حر.
    owner: 'teachers',
    subject: 'teacher',
    personal: {},
    other: [...BASE, 'teacher_id', 'user_id', 'suspended_at', 'lifted_at'],
  },
  teacher_rates: {
    // مالي مش شخصي — محمي بالصلاحيات (payroll.read: الإدارة + المدرس لنفسه بس).
    owner: 'teachers',
    subject: 'teacher',
    personal: {},
    other: [...BASE, 'teacher_id', 'rate_per_hour', 'currency', 'effective_from'],
  },
};

/** الجداول اللي بياناتها بتتمسح بإخفاء هوية الأسرة. */
export const isFamilySubject = (t: TablePrivacy) => (t.subject ?? 'family') === 'family';

/** أسماء الأعمدة الشخصية من السجل (بتدخل في PERSONAL_FIELDS). */
export const REGISTRY_PERSONAL_COLUMNS: readonly string[] = [
  ...new Set(Object.values(PRIVACY_REGISTRY).flatMap((t) => Object.keys(t.personal))),
];
