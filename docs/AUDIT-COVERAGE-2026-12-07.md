# حصر تغطية الـaudit: إيه اللي بيتغيّر من غير ما يتسجل

> **مولّد آليًا** من مسح ساكن لـ`src/**` (بدون `__tests__`) على `45e61fa5a882`. المسح بيلقط SQL المكتوب كنص في الكود (INSERT/UPDATE/DELETE) ونداءات `tx.run(..., {entity: ...})`. **حدوده:** SQL المبني ديناميكيًا مش بيتلقط، والمسح بيبيّن الجداول والملفات مش يثبت تغطية كل حقل. `before/after` اتحدد بوجود المفتاح في نفس نداء `tx.run` (±500 حرف).
## الخلاصة
- جداول بيتكتب فيها من الكود: **129** · جداول ليها صف audit: **124**
- **7** جدول بيتكتب فيه من غير أي صف audit خالص.
- **2** جدول ليه audit بس من غير `before/after` (الحركة بتتسجل، فرق الحقول لأ).
- **20** جدول فيهم نداءات audit بعضها بفرق حقول وبعضها لأ (تغطية جزئية).

## ١) جداول بتتغيّر من غير أي صف audit (أعلى أولوية)

| الجدول | الأولوية | العمليات | الحقول اللي بتتكتب | مكان التغيير | السبب |
|---|---|---|---|---|---|
| `integration_credentials` | P1 مهم | insert/update | account_ciphertext, id, revision, test_job_id, token_ciphertext, updated_at | `src/modules/meta/connection.ts` | أسرار تكاملات — أي تغيير لازم يبان |
| `invoice_reviews` | P1 مهم | insert | created_at, created_by, id, invoice_id, note, reviewed_at, reviewed_by, updated_at | `src/modules/billing/invoice-reviews.ts` | مراجعة فواتير — قرار مالي |
| `tx_guards` | P1 مهم | insert | ok | `src/worker/audit-redaction.ts`, `src/worker/tx.ts` | حمايات المعاملات — تشغيلي |
| `family_stage_events` | P2 متوسط | insert | created_at, created_by, event_date, external_id, family_id, id, source, stage_key | `src/modules/families/stage-events.ts` | تاريخ المراحل مكتوب في stage_history كمان، بس الجدول ده نفسه مش متسجل |
| `audit_redactions` | P3 ممكن يستنى | insert/update | created_at, fields_json, id, reason, requested_by, status, targets_json, updated_at | `src/worker/audit-redaction.ts` | سجل تنقيح نفسه — لو مش متسجل مفيش أثر لمين شال إيه |
| `event_handlers_done` | P3 ممكن يستنى | insert | at, event_id, handler | `src/worker/outbox.ts` | منع تكرار الهاندلرز — تشغيلي |
| `portal_login_attempts` | P3 ممكن يستنى | insert | at, created_at, created_by, email_hash, id, ip, outcome | `src/modules/portal/service.ts` | محاولات دخول البوابة — أمني |

## ٢) جداول ليها audit من غير فرق حقول (before/after ناقص)

| الجدول | الأولوية | عدد نداءات audit | الحقول اللي بتتكتب | مكان التغيير |
|---|---|---|---|---|
| `respondio_credentials` | P1 مهم | 1 | id, last_webhook_at, last_webhook_rejected_at | `src/modules/conversations/service.ts`, `src/modules/conversations/webhook.ts` |
| `import_family_rows` | P3 ممكن يستنى | 1 | status | `src/modules/families/import-privacy.ts` |

## ٣) تغطية جزئية: نفس الجدول فيه نداءات بفرق ونداءات من غيره

| الجدول | الأولوية | نداءات audit | منها بفرق حقول | الحقول اللي بتتكتب | مكان التغيير |
|---|---|---|---|---|---|
| `children` | P1 مهم | 4 | 3 | age_at, age_recorded_at, birth_year, created_at, created_by, deleted_at, family_id, goal_key, id, level_key | `src/modules/families/create-ops.ts`, `src/modules/families/service.ts` |
| `family_contacts` | P1 مهم | 8 | 7 | created_at, created_by, deleted_at, family_id, has_whatsapp, id, is_primary, phone_e164, relation, updated_at | `src/modules/families/create-ops.ts`, `src/modules/families/service.ts` |
| `payment_requests` | P1 مهم | 5 | 4 | amount, confirmed_payment_id, created_at, created_by, currency, decided_at, decided_by, family_id, id, idempotency_key_hash | `src/modules/billing/gateway-requests.ts`, `src/modules/billing/handlers.ts` |
| `staff_members` | P1 مهم | 4 | 3 | active, anonymized_at, created_at, created_by, department_code, display_label, hire_date, id, job_title, phone | `src/modules/billing/departments.ts` |
| `user_sessions` | P1 مهم | 5 | 3 | auth_version, created_at, created_by, deleted_at, expires_at, id, ip, mfa_at, stage, token_hash | `src/modules/core/auth.ts` |
| `users` | P1 مهم | 11 | 7 | active, auth_version, created_at, created_by, email, id, last_login_at, name, password_hash, role | `src/modules/core/auth.ts`, `src/modules/core/users.ts` |
| `assistant_chats` | P2 متوسط | 3 | 1 | active, created_at, created_by, deleted_at, id, job_id, page, question, status, updated_at | `src/modules/assistant/service.ts` |
| `broadcast_recipients` | P2 متوسط | 3 | 2 | broadcast_id, created_at, created_by, family_id, id, message_id, skip_reason, status, updated_at | `src/modules/conversations/broadcasts.ts`, `src/modules/conversations/handlers.ts` |
| `broadcasts` | P2 متوسط | 7 | 5 | body, broadcast_id, created_at, created_by, id, segment_id, sent_count, status, template_id, updated_at | `src/modules/conversations/broadcasts.ts` |
| `meta_audience_members` | P2 متوسط | 5 | 1 | audience_id, audience_key, created_at, em_hash, family_id, first_sent_at, last_sent_at, member_hash, ph_hash, remove_error | `src/modules/meta/capi.ts` |
| `old_chat_batches` | P2 متوسط | 2 | 1 | archive_key, archive_total, assignee_id, chunk_digest, created_at, created_by, id, row_count, start_index, updated_at | `src/modules/families/old-chat-service.ts` |
| `old_chats` | P2 متوسط | 9 | 5 | ai_reserved_day, ai_reserved_neurons, batch_id, created_at, created_by, external_id, family_id, id, job_id, parent_name | `src/modules/families/import-privacy.ts`, `src/modules/families/old-chat-service.ts` |
| `password_reset_codes` | P2 متوسط | 10 | 9 | code_hash, created_at, email_error, email_sent_at, email_status, expires_at, flagged_redeem, id, issued_by, issuer_ip_hash | `src/modules/core/users.ts` |
| `referrals` | P2 متوسط | 3 | 2 | approved_by, created_at, created_by, deleted_at, id, referred_family_id, referrer_family_id, reward_currency, reward_status, reward_value | `src/modules/families/service.ts` |
| `segments` | P2 متوسط | 2 | 1 | created_at, created_by, deleted_at, filter_key, id, name, params_json, updated_at | `src/modules/conversations/broadcasts.ts` |
| `testimonial_consents` | P2 متوسط | 3 | 2 | consent_given_at, content_ref, created_at, created_by, evidence_ref, family_id, id, includes_child_media, method, recorded_by | `src/modules/families/phase2.ts`, `src/modules/families/service.ts` |
| `assistant_drafts` | P3 ممكن يستنى | 6 | 4 | body, created_at, created_by, family_id, id, job_id, kind, requested_by, status, updated_at | `src/modules/assistant/service.ts` |
| `message_log` | P3 ممكن يستنى | 6 | 5 | ad_campaign_id, ad_id, ad_referral, at, attempts, body, broadcast_id, business_number, by_user_id, category | `src/modules/conversations/handlers.ts`, `src/modules/conversations/service.ts` |
| `meta_pending_removals` | P3 ممكن يستنى | 5 | 1 | attempts, audience_id, completed_at, created_at, em_hash, id, last_error, member_hash, ph_hash, reason | `src/modules/meta/capi.ts` |
| `whatsapp_windows` | P3 ممكن يستنى | 5 | 3 | awaiting_since, created_at, created_by, escalated_at, family_id, id, last_client_msg_at, last_out_at, updated_at, window_24h_until | `src/modules/conversations/handlers.ts`, `src/modules/conversations/service.ts` |

## ٤) باقي الجداول (audit كامل من ناحية النداءات)

| الجدول | الأولوية | الحقول اللي بتتكتب | مكان التغيير |
|---|---|---|---|
| `academy_assets` | P2 متوسط | byte_size, bytes, created_at, created_by, id, kind, mime, updated_at | `src/modules/core/academy-profile.ts` |
| `account_reconciliations` | P2 متوسط | account_id, created_at, created_by, currency, difference, id, ledger_balance, period | `src/modules/billing/ledger-treasury.ts` |
| `ad_spend_account_history` | P2 متوسط | account_id, active, created_at, created_by, id, sync_start_date, version | `src/modules/billing/ad-spend.ts` |
| `ad_spend_accounts` | P2 متوسط | created_at, created_by, currency, id, platform, platform_account_id | `src/modules/billing/ad-spend.ts` |
| `ad_spend_daily` | P2 متوسط | id | `src/modules/meta/service.ts` |
| `ad_spend_entries` | P2 متوسط | account_id, account_version, amount, campaign_key, created_at, created_by, currency, day | `src/modules/billing/ad-spend.ts` |
| `ad_spend_observations` | P2 متوسط | account_id, account_version, amount, campaign_key, created_at, created_by, currency, day | `src/modules/billing/ad-spend.ts` |
| `ad_spend_postings` | P2 متوسط | category_version_id, created_at, created_by, id, journal_id, posting_date, reason_code | `src/modules/billing/ad-spend-ledger.ts` |
| `ads_attribution` | P2 متوسط | ad_id, campaign_id, clicked_at, created_at, created_by, ctwa_clid, family_id, id | `src/modules/families/create-ops.ts`, `src/modules/families/phase2.ts` |
| `assistant_usage` | P2 متوسط | calls, day, neurons, updated_at | `src/modules/assistant/service.ts` |
| `audit_log` | P2 متوسط | action, actor, after_json, at, before_json, entity, entity_id, id | `src/worker/alerts.ts`, `src/worker/audit-redaction.ts` |
| `credit_applications` | P2 متوسط | amount, created_at, created_by, currency, id, idempotency_key_hash, invoice_id, journal_id | `src/modules/billing/credit-applications.ts` |
| `credit_ledger` | P2 متوسط | amount, created_at, created_by, currency, id, origin_id, source_id, source_type | `src/modules/billing/correction-common.ts`, `src/modules/billing/credit-notes.ts` |
| `credit_lot_restores` | P2 متوسط | amount, created_at, created_by, currency, id, lot_id, refund_id | `src/modules/billing/refunds.ts` |
| `credit_note_history` | P2 متوسط | created_at, created_by, credit_amount, debt_reduction, id, journal_id, note_id, status | `src/modules/billing/credit-notes.ts` |
| `credit_notes` | P2 متوسط | amount, created_at, created_by, currency, id, idempotency_key_hash, invoice_id, reason_code | `src/modules/billing/credit-notes.ts` |
| `daily_stats` | P2 متوسط | currency, metric_key, source_version, stat_date, value | `src/modules/reports/daily-stats.ts` |
| `departments` | P2 متوسط | active, code, counts_as_acquisition_cost, created_at, created_by, expense_category_code, label_ar, payroll_backend | `src/modules/billing/departments.ts` |
| `drive_credentials` | P1 مهم | client_id, client_secret_ciphertext, code_ciphertext, folder_id, id, last_error, link_job_id, linked_at | `src/modules/core/drive-link.ts` |
| `email_log` | P2 متوسط | created_at, created_by, dedupe_key, family_id, id, kind, last_error, next_attempt_at | `src/modules/email/service.ts` |
| `email_templates` | P2 متوسط | body, id, subject, updated_at, updated_by | `src/modules/email/service.ts` |
| `entity_messages` | P2 متوسط | body, created_at, created_by, deleted_at, deleted_by, entity_id, entity_type, id | `src/modules/chatter/service.ts` |
| `events` | P2 متوسط | at, attempts, emitted_by, id, last_error, locked_until, name, payload_json | `src/worker/audit-redaction.ts`, `src/worker/outbox.ts` |
| `exchange_rates` | P2 متوسط | carried_from_date, created_at, created_by, effective_date, fetched_at, from_currency, id, idempotency_key_hash | `src/modules/billing/exchange-rates-manual.ts`, `src/modules/billing/exchange-rates.ts` |
| `expense_history` | P2 متوسط | amount, category_code, category_version_id, created_at, created_by, currency, description, expense_date | `src/modules/billing/expenses.ts` |
| `expense_payments` | P2 متوسط | amount, created_at, created_by, currency, expense_id, id, idempotency_key_hash, journal_id | `src/modules/billing/expense-ledger.ts` |
| `expenses` | P2 متوسط | created_at, created_by, id, idempotency_key_hash | `src/modules/billing/expenses.ts` |
| `families` | P1 مهم | ads_opt_out, ads_opt_out_at, anonymized_at, assignee_id, contact_opt_out, contact_opt_out_at, country, created_at | `src/modules/families/create-ops.ts`, `src/modules/families/handlers.ts` |
| `family_objections` | P2 متوسط | at, created_at, created_by, family_id, id, note, objection_key, updated_at | `src/modules/families/service.ts` |
| `financial_categories` | P2 متوسط | category_type, code, created_at, created_by, id | `src/modules/billing/ledger-catalog.ts` |
| `financial_category_history` | P2 متوسط | account_id, active, category_id, created_at, created_by, id, label, version | `src/modules/billing/ledger-catalog.ts` |
| `financial_source_types` | P2 متوسط | active, code, created_at, created_by, id, updated_at | `src/modules/billing/ledger-catalog.ts` |
| `fx_conversion_rates` | P2 متوسط | conversion_id, created_at, created_by, reference_rate_id | `src/modules/billing/ledger-fx.ts` |
| `fx_source_settings` | P2 متوسط | code, enabled, updated_at, updated_by | `src/modules/billing/fx-settings.ts` |
| `gmail_credentials` | P1 مهم | client_id, client_secret_ciphertext, code_ciphertext, from_address, from_name, id, last_error, link_job_id | `src/modules/email/connection.ts` |
| `import_rejections` | P2 متوسط | created_at, created_by, id, import_id, kind, reason_key, row_number, updated_at | `src/modules/core/import-report.ts` |
| `imports` | P2 متوسط | at, created_at, created_by, declared_children, declared_families, declared_subscriptions, declared_teachers, id | `src/modules/core/import-api.ts`, `src/modules/core/import-report.ts` |
| `invoice_draft_history` | P2 متوسط | actor_role, cap_bps, created_at, created_by, draft_id, id, invoice_id, owner_override | `src/modules/billing/invoice-drafts.ts` |
| `invoice_draft_lines` | P1 مهم | amount, created_at, created_by, currency, discount_mode, discount_value, draft_id, id | `src/modules/billing/invoice-drafts.ts` |
| `invoice_draft_requests` | P2 متوسط | created_at, created_by, draft_id, key_hash, request_hash | `src/modules/billing/finance-invoice.ts` |
| `invoice_drafts` | P1 مهم | cap_bps, created_at, created_by, currency, deleted_at, discount_mode, discount_total, discount_value | `src/modules/billing/invoice-drafts.ts` |
| `invoice_issuances` | P1 مهم | created_at, created_by, id, idempotency_key_hash, invoice_id, request_hash | `src/modules/billing/invoice-issuance.ts` |
| `invoice_lines` | P1 مهم | amount, created_at, created_by, currency, discount_amount, id, invoice_id, kind | `src/modules/billing/invoice-issuance.ts` |
| `invoice_notes` | P1 مهم | body, created_at, created_by, id, invoice_id | `src/modules/billing/invoice-page.ts` |
| `invoice_opening_balances` | P1 مهم | amount, created_at, created_by, currency, family_id, invoice_id, journal_id, posting_date | `src/modules/billing/invoice-opening.ts` |
| `invoices` | P1 مهم | created_at, created_by, currency, discount_total, due_date, family_id, family_name_snapshot, family_name_state_snapshot | `src/modules/billing/credit-applications.ts`, `src/modules/billing/credit-notes.ts` |
| `jobs` | P2 متوسط | attempts, created_at, created_by, cursor, error, id, locked_until, payload_json | `src/worker/audit-redaction.ts`, `src/worker/jobs.ts` |
| `journal_entries` | P1 مهم | created_at, created_by, currency, id, posting_date, posting_kind, reversal_of, source_id | `src/modules/billing/ledger-posting.ts` |
| `journal_lines` | P1 مهم | account_id, category_version_id, created_at, created_by, credit, currency, debit, entry_id | `src/modules/billing/ledger-posting.ts` |
| `ledger_accounts` | P2 متوسط | account_type, active, code, created_at, created_by, id, is_cash_type, label | `src/modules/billing/ledger-catalog.ts` |
| `lesson_conflicts` | P2 متوسط | created_at, created_by, duration_min, family_id, id, local_date, note, opened_at | `src/modules/subscriptions/handlers.ts`, `src/modules/subscriptions/lesson-generation.ts` |
| `lessons` | P2 متوسط | changed_by_party, created_at, created_by, deleted_at, duration_min, family_id, id, join_url | `src/modules/subscriptions/handlers.ts`, `src/modules/subscriptions/lesson-generation.ts` |
| `login_attempts` | P3 ممكن يستنى | created_at, created_by, fail_count, first_fail_at, id, key_hash, locked_until, updated_at | `src/modules/core/auth.ts`, `src/modules/portal/service.ts` |
| `message_templates` | P2 متوسط | active, body, category, created_at, created_by, id, language, provider_name | `src/modules/conversations/service.ts` |
| `meta_audience_runs` | P3 ممكن يستنى | audience_id, audience_key, created_at, created_by, error, families_sent, finished_at, id | `src/modules/meta/capi.ts` |
| `meta_events` | P3 ممكن يستنى | attempts, created_at, created_by, currency, deleted_at, event_at, event_key, family_id | `src/modules/meta/capi.ts` |
| `notification_queue` | P2 متوسط | attempts, channel, created_at, created_by, dedupe_key, expires_at, external_id, family_id | `src/modules/tasks/handlers.ts`, `src/modules/tasks/notification-delivery.ts` |
| `opt_out_suppression` | P2 متوسط | channel, created_at, created_by, evidence, family_id, id, identity_hash, identity_kind | `src/modules/families/opt-out.ts`, `src/modules/families/service.ts` |
| `packages` | P1 مهم | active, created_at, created_by, id, key, lesson_minutes, lessons_per_week, updated_at | `src/modules/subscriptions/service.ts` |
| `payment_allocation_reversals` | P1 مهم | allocation_id, amount, created_at, created_by, currency, id, reversal_id | `src/modules/billing/payment-reversals.ts` |
| `payment_allocations` | P1 مهم | amount, created_at, created_by, currency, id, invoice_id, invoice_status_after, payment_id | `src/modules/billing/service.ts` |
| `payment_links` | P1 مهم | amount, checks, created_at, created_by, currency, error, expires_at, family_id | `src/modules/paylinks/service.ts` |
| `payment_posting_deferrals` | P2 متوسط | created_at, created_by, id, journal_id, original_date, payment_id, period_lock_action_id, posting_date | `src/modules/billing/ledger-legacy.ts` |
| `payment_rejection_reasons` | P2 متوسط | active, code, created_at, created_by, id, label, requires_note, sort_order | `src/modules/billing/rejection-reasons.ts` |
| `payment_request_allocations` | P2 متوسط | amount, created_at, created_by, currency, id, invoice_id, request_id, updated_at | `src/modules/billing/gateway-requests.ts`, `src/modules/billing/requests.ts` |
| `payment_reversal_receipts` | P2 متوسط | created_at, created_by, id | `src/modules/billing/payment-reversals.ts` |
| `payment_reversals` | P1 مهم | amount, created_at, created_by, currency, id, idempotency_key_hash, journal_id, mode | `src/modules/billing/payment-reversals.ts` |
| `payments` | P1 مهم | account_id, amount, created_at, created_by, currency, family_id, id, idempotency_key_hash | `src/modules/billing/ledger-reconciliation.ts`, `src/modules/billing/service.ts` |
| `payroll_documents` | P2 متوسط | created_at, created_by, id, idempotency_key_hash | `src/modules/billing/payroll.ts` |
| `payroll_history` | P2 متوسط | amount, category_code, category_version_id, created_at, created_by, currency, id, journal_id | `src/modules/billing/payroll.ts` |
| `payroll_payments` | P1 مهم | amount, created_at, created_by, currency, id, idempotency_key_hash, journal_id, payment_date | `src/modules/billing/payroll-ledger.ts` |
| `period_lock_actions` | P2 متوسط | action, created_at, created_by, id, period, version | `src/modules/billing/ledger-periods.ts` |
| `portal_logins` | P1 مهم | created_at, created_by, error, expires_at, family_id, id, portal_auth_version, sent_at | `src/modules/portal/service.ts` |
| `portal_sessions` | P1 مهم | created_at, created_by, expires_at, family_id, id, login_id, portal_auth_version, revoked_at | `src/modules/portal/service.ts` |
| `preapproved_map` | P3 ممكن يستنى | active, ad_id, campaign_id, created_at, created_by, id, message_text, updated_at | `src/modules/families/service.ts` |
| `price_list` | P1 مهم | amount, confirmed_at, confirmed_by, created_at, created_by, currency, deleted_at, effective_from | `src/modules/billing/price-confirmation.ts`, `src/modules/billing/prices.ts` |
| `progress_reports` | P2 متوسط | attendance_json, child_id, content_state, correction_reason, created_at, created_by, family_id, id | `src/modules/subscriptions/handlers.ts`, `src/modules/subscriptions/progress.ts` |
| `qualification_answers` | P2 متوسط | answer, answered_at, created_at, created_by, deleted_at, family_id, id, question_key | `src/modules/families/service.ts` |
| `referral_asks` | P2 متوسط | asked_at, asked_by, created_at, created_by, family_id, id, outcome, outcome_at | `src/modules/families/phase2.ts`, `src/modules/families/service.ts` |
| `refund_approval_cancellations` | P2 متوسط | approval_id, cancelled_at, cancelled_by, reason | `src/modules/billing/refunds.ts` |
| `refund_approvals` | P1 مهم | allocations_json, amount, created_at, created_by, credit_lot_id, currency, id, idempotency_key_hash | `src/modules/billing/refunds.ts` |
| `refund_cancellation_receipts` | P2 متوسط | completed_at, completed_by, created_at, created_by, journal_id, refund_id | `src/modules/billing/refunds.ts` |
| `refund_cancellations` | P1 مهم | cancelled_at, cancelled_by, created_at, reason, refund_id | `src/modules/billing/refunds.ts` |
| `refund_posting_deferrals` | P1 مهم | created_at, created_by, id, journal_id, original_date, period_lock_action_id, posting_date, reason_code | `src/modules/billing/ledger-legacy.ts` |
| `refunds` | P1 مهم | allocations_json, amount, approval_id, created_at, created_by, credit_lot_id, currency, id | `src/modules/billing/refunds.ts` |
| `schedules` | P2 متوسط | created_at, created_by, id, start_local, subscription_id, tz, updated_at, weekday | `src/modules/subscriptions/booking.ts` |
| `settings` | P1 مهم | created_at, created_by, deleted_at, id, key, updated_at, value_json | `src/modules/core/academy-profile.ts`, `src/modules/core/drive-backup.ts` |
| `settings_change_history` | P3 ممكن يستنى | changed_at, changed_by, effective_from, id, new_value_json, old_value_json, reason, setting_key | `src/modules/core/settings-history.ts` |
| `staff_payroll_documents` | P2 متوسط | created_at, created_by, id, idempotency_key_hash | `src/modules/billing/staff-payroll.ts` |
| `staff_payroll_history` | P2 متوسط | amount, category_code, category_version_id, confirmed_at, confirmed_by, counts_as_acquisition_cost, created_at, created_by | `src/modules/billing/staff-payroll-ledger.ts`, `src/modules/billing/staff-payroll.ts` |
| `staff_payroll_payments` | P1 مهم | amount, created_at, created_by, currency, id, idempotency_key_hash, journal_id, payment_date | `src/modules/billing/staff-payroll-ledger.ts` |
| `stage_history` | P2 متوسط | actor, at, by_user_id, created_at, created_by, family_id, from_stage_key, id | `src/modules/pipeline/handlers.ts`, `src/modules/pipeline/service.ts` |
| `subscriptions` | P1 مهم | agreed_amount, child_id, created_at, created_by, currency, family_id, id, lessons_generated_until | `src/modules/subscriptions/create-ops.ts`, `src/modules/subscriptions/handlers.ts` |
| `task_write_requests` | P2 متوسط | created_at, created_by, key_hash, request_hash, task_id | `src/modules/tasks/write-service.ts` |
| `tasks` | P2 متوسط | assignee_id, created_at, created_by, dedupe_key, due_at, family_id, id, scope | `src/modules/tasks/followup-cadence.ts`, `src/modules/tasks/handlers.ts` |
| `teacher_availability` | P2 متوسط | created_at, created_by, deleted_at, end_local, id, start_local, teacher_id, tz | `src/modules/teachers/service.ts` |
| `teacher_rates` | P2 متوسط | created_at, created_by, currency, effective_from, id, rate_per_hour, teacher_id, updated_at | `src/modules/teachers/service.ts` |
| `teacher_suspensions` | P2 متوسط | actor, created_at, created_by, id, lifted_at, note, reason_key, suspended_at | `src/modules/teachers/service.ts` |
| `teachers` | P1 مهم | active, created_at, created_by, default_join_url, gender, id, languages, max_weekly_minutes | `src/modules/teachers/create-ops.ts`, `src/modules/teachers/service.ts` |
| `trials` | P2 متوسط | child_id, created_at, created_by, duration_min, family_id, id, offer_sent_at, report_lessons_per_week | `src/modules/trials/handlers.ts`, `src/modules/trials/service.ts` |

## ٥) ملاحظات للتنفيذ
- الشاتر (`entity_messages`) بيعرض صفوف `system` اللي الـaudit بيبعتها + `audit_log` عن طريق `LedgerAudit.tsx`؛ فأي صف في (١) أو (٢) مش هيظهر في «سجل التغييرات».
- الترتيب المقترح: (١) بترتيب P1، بعدين (٢) P1، بعدين (٣) P1، وبعد كده الباقي.
- لكل جدول في (١): إضافة `tx.run` مع `entity` + `before/after` جوه نفس الترانزاكشن اللي بيكتب، مش بعده.
