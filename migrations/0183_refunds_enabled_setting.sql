-- 7 ديسمبر 2026 (QA المحاسب): مفتاح المرتجعات finance.refunds_enabled بقى إعداد مسجل (أول مفتاح منطقي bool).
-- توسيع قائمة المفاتيح المسموح بيها في سجل تغييرات الإعدادات من غير تعديل ميجريشن قديم (نفس شكل 0162).
-- الفرق الوحيد: قيمة المفتاح ده true/false مش رقم، فالحُرّاس بيفرّقوا بين النوعين.
CREATE TABLE settings_change_history_0183 (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id)=26 AND id GLOB '[0-7]*' AND id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*'),
  setting_key TEXT NOT NULL CHECK (setting_key IN ('finance.overdue_grace_days','finance.future_skew_minutes','finance.backdate_days_sales','finance.max_allocations','payment.request_reminder_hours','payment.request_escalation_days','payment.request_late_review_days','academic.capacity_block_percent','subscription.retry_key_retention_hours','notifications.quiet_hours_start','notifications.quiet_hours_end','notifications.max_send_attempts','notifications.retry_backoff_base_minutes','notifications.trial_reminder_24h_lead_hours','notifications.trial_reminder_1h_lead_hours','finance.invoice_discount_cap_bps','finance.invoice_discount_owner_cap_bps','finance.sibling_discount_mode','finance.sibling_discount_bps','finance.sibling_discount_fixed_usd','finance.sibling_discount_fixed_egp','finance.sibling_discount_scope','subscription.pause_reminder_days_before','general.backup_drive_enabled','general.backup_every_days','general.backup_keep_count','crm_sales.reply_sla_minutes','crm_sales.work_start_hour','crm_sales.work_end_hour','crm_sales.referral_ask_cooldown_days','academic.progress_report_good_rating','academic.progress_report_send_days','academic.progress_report_fill_day','integrations.ai_enabled','integrations.ai_daily_neuron_limit','integrations.paylink_auto_on_invoice','integrations.email_payment_link','integrations.email_overdue_reminder','integrations.parent_portal_enabled','crm_sales.email_followup_enabled','crm_sales.email_followup_after_days','crm_sales.email_followup_every_days','crm_sales.email_followup_max','crm_sales.market_canada','finance.payment_terms_days','finance.refunds_enabled')),
  old_value_json TEXT NOT NULL CHECK (CASE WHEN json_valid(old_value_json) THEN json_type(old_value_json) IN ('integer','true','false') ELSE 0 END),
  new_value_json TEXT NOT NULL CHECK (CASE WHEN json_valid(new_value_json) THEN json_type(new_value_json) IN ('integer','true','false') ELSE 0 END),
  changed_by TEXT NOT NULL CHECK (substr(changed_by,1,5)='user:' AND length(trim(substr(changed_by,6)))>0),
  changed_at TEXT NOT NULL CHECK (length(changed_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',changed_at) IS changed_at),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 200 AND length(reason)<=200 AND instr(reason,char(0))=0),
  effective_from TEXT NOT NULL CHECK (effective_from=changed_at),
  CHECK (json_extract(old_value_json,'$')<>json_extract(new_value_json,'$')),
  CHECK (CASE setting_key
    WHEN 'finance.refunds_enabled' THEN json_type(old_value_json) IN ('true','false') AND json_type(new_value_json) IN ('true','false')
    WHEN json_type(old_value_json)<>'integer' OR json_type(new_value_json)<>'integer' THEN 0
    WHEN 'finance.overdue_grace_days' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 30 AND json_extract(new_value_json,'$') BETWEEN 0 AND 30
    WHEN 'finance.future_skew_minutes' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 5 AND json_extract(new_value_json,'$') BETWEEN 0 AND 5
    WHEN 'finance.backdate_days_sales' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 30 AND json_extract(new_value_json,'$') BETWEEN 0 AND 30
    WHEN 'finance.max_allocations' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 50 AND json_extract(new_value_json,'$') BETWEEN 1 AND 50
    WHEN 'payment.request_reminder_hours' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 168 AND json_extract(new_value_json,'$') BETWEEN 1 AND 168
    WHEN 'payment.request_escalation_days' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 30 AND json_extract(new_value_json,'$') BETWEEN 1 AND 30
    WHEN 'payment.request_late_review_days' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 90 AND json_extract(new_value_json,'$') BETWEEN 1 AND 90
    WHEN 'academic.capacity_block_percent' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 100 AND json_extract(new_value_json,'$') BETWEEN 1 AND 100
    WHEN 'subscription.retry_key_retention_hours' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 168 AND json_extract(new_value_json,'$') BETWEEN 1 AND 168
    WHEN 'notifications.quiet_hours_start' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 23 AND json_extract(new_value_json,'$') BETWEEN 0 AND 23
    WHEN 'notifications.quiet_hours_end' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 23 AND json_extract(new_value_json,'$') BETWEEN 0 AND 23
    WHEN 'notifications.max_send_attempts' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 5 AND json_extract(new_value_json,'$') BETWEEN 1 AND 5
    WHEN 'notifications.retry_backoff_base_minutes' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 60 AND json_extract(new_value_json,'$') BETWEEN 1 AND 60
    WHEN 'notifications.trial_reminder_24h_lead_hours' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 168 AND json_extract(new_value_json,'$') BETWEEN 1 AND 168
    WHEN 'notifications.trial_reminder_1h_lead_hours' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 168 AND json_extract(new_value_json,'$') BETWEEN 1 AND 168
    WHEN 'finance.invoice_discount_cap_bps' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 10000 AND json_extract(new_value_json,'$') BETWEEN 0 AND 10000
    WHEN 'finance.invoice_discount_owner_cap_bps' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 10000 AND json_extract(new_value_json,'$') BETWEEN 0 AND 10000
    WHEN 'finance.sibling_discount_mode' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 2 AND json_extract(new_value_json,'$') BETWEEN 0 AND 2
    WHEN 'finance.sibling_discount_bps' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 10000 AND json_extract(new_value_json,'$') BETWEEN 0 AND 10000
    WHEN 'finance.sibling_discount_fixed_usd' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 10000000 AND json_extract(new_value_json,'$') BETWEEN 0 AND 10000000
    WHEN 'finance.sibling_discount_fixed_egp' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 100000000 AND json_extract(new_value_json,'$') BETWEEN 0 AND 100000000
    WHEN 'finance.sibling_discount_scope' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 2 AND json_extract(new_value_json,'$') BETWEEN 1 AND 2
    WHEN 'subscription.pause_reminder_days_before' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 30 AND json_extract(new_value_json,'$') BETWEEN 1 AND 30
    WHEN 'general.backup_drive_enabled' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 1 AND json_extract(new_value_json,'$') BETWEEN 0 AND 1
    WHEN 'general.backup_every_days' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 30 AND json_extract(new_value_json,'$') BETWEEN 1 AND 30
    WHEN 'general.backup_keep_count' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 60 AND json_extract(new_value_json,'$') BETWEEN 1 AND 60
    WHEN 'crm_sales.reply_sla_minutes' THEN json_extract(old_value_json,'$') BETWEEN 5 AND 1440 AND json_extract(new_value_json,'$') BETWEEN 5 AND 1440
    WHEN 'crm_sales.work_start_hour' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 23 AND json_extract(new_value_json,'$') BETWEEN 0 AND 23
    WHEN 'crm_sales.work_end_hour' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 24 AND json_extract(new_value_json,'$') BETWEEN 1 AND 24
    WHEN 'crm_sales.referral_ask_cooldown_days' THEN json_extract(old_value_json,'$') BETWEEN 7 AND 365 AND json_extract(new_value_json,'$') BETWEEN 7 AND 365
    WHEN 'academic.progress_report_good_rating' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 5 AND json_extract(new_value_json,'$') BETWEEN 1 AND 5
    WHEN 'academic.progress_report_send_days' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 30 AND json_extract(new_value_json,'$') BETWEEN 1 AND 30
    WHEN 'academic.progress_report_fill_day' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 28 AND json_extract(new_value_json,'$') BETWEEN 1 AND 28
    WHEN 'integrations.ai_enabled' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 1 AND json_extract(new_value_json,'$') BETWEEN 0 AND 1
    WHEN 'integrations.ai_daily_neuron_limit' THEN json_extract(old_value_json,'$') BETWEEN 100 AND 10000 AND json_extract(new_value_json,'$') BETWEEN 100 AND 10000
    WHEN 'integrations.paylink_auto_on_invoice' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 1 AND json_extract(new_value_json,'$') BETWEEN 0 AND 1
    WHEN 'integrations.email_payment_link' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 1 AND json_extract(new_value_json,'$') BETWEEN 0 AND 1
    WHEN 'integrations.email_overdue_reminder' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 1 AND json_extract(new_value_json,'$') BETWEEN 0 AND 1
    WHEN 'integrations.parent_portal_enabled' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 1 AND json_extract(new_value_json,'$') BETWEEN 0 AND 1
    WHEN 'crm_sales.email_followup_enabled' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 1 AND json_extract(new_value_json,'$') BETWEEN 0 AND 1
    WHEN 'crm_sales.email_followup_after_days' THEN json_extract(old_value_json,'$') BETWEEN 3 AND 30 AND json_extract(new_value_json,'$') BETWEEN 3 AND 30
    WHEN 'crm_sales.email_followup_every_days' THEN json_extract(old_value_json,'$') BETWEEN 3 AND 60 AND json_extract(new_value_json,'$') BETWEEN 3 AND 60
    WHEN 'crm_sales.email_followup_max' THEN json_extract(old_value_json,'$') BETWEEN 1 AND 5 AND json_extract(new_value_json,'$') BETWEEN 1 AND 5
    WHEN 'crm_sales.market_canada' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 1 AND json_extract(new_value_json,'$') BETWEEN 0 AND 1
    WHEN 'finance.payment_terms_days' THEN json_extract(old_value_json,'$') BETWEEN 0 AND 120 AND json_extract(new_value_json,'$') BETWEEN 0 AND 120
    ELSE 0 END)
);
INSERT INTO settings_change_history_0183(id,setting_key,old_value_json,new_value_json,changed_by,changed_at,reason,effective_from) SELECT id,setting_key,old_value_json,new_value_json,changed_by,changed_at,reason,effective_from FROM settings_change_history;
DROP TABLE settings_change_history;
ALTER TABLE settings_change_history_0183 RENAME TO settings_change_history;
-- نفس حُرّاس 0026/0027 (append-only): الجدول اتعاد بناؤه فالحرّاس اتعملوا من جديد.
CREATE TRIGGER settings_history_no_update BEFORE UPDATE ON settings_change_history
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;
CREATE TRIGGER settings_history_no_delete BEFORE DELETE ON settings_change_history
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;
CREATE TRIGGER settings_history_no_replace BEFORE INSERT ON settings_change_history
WHEN EXISTS(SELECT 1 FROM settings_change_history WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;
