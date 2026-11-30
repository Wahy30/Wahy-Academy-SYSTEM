-- 0090 المرحلة ٤ (أحمد، ٣٠ نوفمبر ٢٠٢٦ «نفذ المرحلة الرابعة»): لينكات الدفع (PayPal)، المتابعة بالإيميل (Gmail)، بوابة ولي الأمر،
-- سوق كندا (إعداد)، وأتمتة تذكير الدفع. كل حاجة مقفولة افتراضيًا وبتتفتح من شاشة الإعدادات.
-- قاعدة v2.3: بيانات الربط مشفرة بس (AES-GCM)، write-only، للمالك بس. ممنوع أي بيانات كارت أو حساب بنكي (CLAUDE.md §٣) — رقم العملية بس.

-- ===== لينكات الدفع (وحدة paylinks — الكاتب الوحيد) =====
CREATE TABLE paypal_credentials (
  id TEXT PRIMARY KEY CHECK (id = 'paypal'),
  revision TEXT NOT NULL CHECK (length(revision) = 26),
  client_id_ciphertext TEXT CHECK (client_id_ciphertext IS NULL OR substr(client_id_ciphertext, 1, 3) = 'v1.'),
  secret_ciphertext TEXT CHECK (secret_ciphertext IS NULL OR substr(secret_ciphertext, 1, 3) = 'v1.'),
  mode TEXT NOT NULL DEFAULT 'sandbox' CHECK (mode IN ('sandbox', 'live')),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  test_job_id TEXT,
  test_status TEXT CHECK (test_status IS NULL OR test_status IN ('testing', 'connected', 'failed')),
  test_error TEXT CHECK (test_error IS NULL OR length(test_error) <= 120),
  tested_at TEXT,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  CHECK ((client_id_ciphertext IS NULL) = (secret_ciphertext IS NULL)),
  CHECK (enabled = 0 OR secret_ciphertext IS NOT NULL)
);

-- لينك دفع لفاتورة: المبلغ = المتبقي على الفاتورة وقت الإنشاء (snapshot). الدفع نفسه بيتسجل في billing كـ «طلب دفعة» مستني تأكيد الإدارة.
CREATE TABLE payment_links (
  id TEXT PRIMARY KEY CHECK (length(id) = 26),
  family_id TEXT NOT NULL REFERENCES families(id),
  invoice_id TEXT NOT NULL REFERENCES invoices(id),
  provider TEXT NOT NULL DEFAULT 'paypal' CHECK (provider IN ('paypal')),
  mode TEXT NOT NULL CHECK (mode IN ('sandbox', 'live')),
  amount INTEGER NOT NULL CHECK (typeof(amount) = 'integer' AND amount BETWEEN 1 AND 100000000),
  currency TEXT NOT NULL CHECK (currency IN ('USD')),
  status TEXT NOT NULL CHECK (status IN ('creating', 'open', 'paid', 'cancelling', 'cancelled', 'expired', 'failed', 'external')),
  provider_invoice_id TEXT UNIQUE CHECK (provider_invoice_id IS NULL OR (length(provider_invoice_id) BETWEEN 4 AND 64 AND provider_invoice_id NOT GLOB '*[^A-Za-z0-9-]*')),
  url TEXT CHECK (url IS NULL OR (substr(url, 1, 8) = 'https://' AND length(url) <= 500)),
  provider_txn_id TEXT CHECK (provider_txn_id IS NULL OR (length(provider_txn_id) BETWEEN 4 AND 64 AND provider_txn_id NOT GLOB '*[^A-Za-z0-9-]*')),
  error TEXT CHECK (error IS NULL OR length(error) <= 120),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  checks INTEGER NOT NULL DEFAULT 0 CHECK (checks >= 0),
  next_check_at TEXT,
  expires_at TEXT NOT NULL,
  opened_at TEXT, paid_at TEXT, closed_at TEXT,
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  CHECK ((status IN ('open', 'paid', 'cancelling')) <= (url IS NOT NULL AND provider_invoice_id IS NOT NULL)),
  CHECK ((status = 'paid') = (provider_txn_id IS NOT NULL AND paid_at IS NOT NULL))
);
CREATE INDEX idx_payment_links_family ON payment_links (family_id);
CREATE INDEX idx_payment_links_invoice ON payment_links (invoice_id);
CREATE INDEX idx_payment_links_check ON payment_links (status, next_check_at);
-- لينك واحد شغال لكل فاتورة.
CREATE UNIQUE INDEX idx_payment_links_live ON payment_links (invoice_id) WHERE status IN ('creating', 'open', 'cancelling');

-- ===== الإيميل (وحدة email — الكاتب الوحيد) =====
-- Gmail بتاع الأكاديمية (مجاني) عن طريق OAuth من شاشة الإعدادات — صلاحية gmail.send بس.
CREATE TABLE gmail_credentials (
  id TEXT PRIMARY KEY CHECK (id = 'gmail'),
  revision TEXT NOT NULL CHECK (length(revision) = 26),
  client_id TEXT NOT NULL CHECK (length(client_id) BETWEEN 20 AND 200),
  client_secret_ciphertext TEXT NOT NULL CHECK (substr(client_secret_ciphertext, 1, 3) = 'v1.'),
  from_address TEXT CHECK (from_address IS NULL OR (length(from_address) BETWEEN 6 AND 120 AND from_address LIKE '%_@_%._%')),
  from_name TEXT CHECK (from_name IS NULL OR length(from_name) BETWEEN 1 AND 60),
  redirect_uri TEXT CHECK (redirect_uri IS NULL OR ((substr(redirect_uri, 1, 8) = 'https://' OR substr(redirect_uri, 1, 16) = 'http://localhost') AND length(redirect_uri) <= 200)),
  state_hash TEXT CHECK (state_hash IS NULL OR length(state_hash) = 64),
  state_user_id TEXT,
  state_expires_at TEXT,
  code_ciphertext TEXT CHECK (code_ciphertext IS NULL OR substr(code_ciphertext, 1, 3) = 'v1.'),
  link_job_id TEXT,
  refresh_token_ciphertext TEXT CHECK (refresh_token_ciphertext IS NULL OR substr(refresh_token_ciphertext, 1, 3) = 'v1.'),
  linked_at TEXT,
  test_job_id TEXT,
  test_status TEXT CHECK (test_status IS NULL OR test_status IN ('testing', 'connected', 'failed')),
  test_error TEXT CHECK (test_error IS NULL OR length(test_error) <= 200),
  tested_at TEXT,
  last_error TEXT CHECK (last_error IS NULL OR length(last_error) <= 200),
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

-- قوالب الإيميل بمفاتيح ثابتة في الكود؛ العنوان والنص بيتعدلوا من الإعدادات. placeholders: {parent_first_name} {amount} {link} {due_date} {unsubscribe_link}
CREATE TABLE email_templates (
  id TEXT PRIMARY KEY,
  template_key TEXT NOT NULL UNIQUE CHECK (template_key IN ('followup_1', 'followup_2', 'payment_link', 'overdue_reminder', 'portal_login')),
  category TEXT NOT NULL CHECK (category IN ('marketing', 'service')),
  subject TEXT NOT NULL CHECK (length(trim(subject)) BETWEEN 1 AND 150),
  body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 4000),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, updated_by TEXT, deleted_at TEXT
);
INSERT INTO email_templates (id, template_key, category, subject, body, created_at, updated_at) VALUES
('01JPH4EMA1L0000000000F0001', 'followup_1', 'marketing', 'Your free trial class at Wahy Academy',
 'Assalamu alaikum {parent_first_name},

We spoke on WhatsApp a few days ago about Quran classes for your child. Our Azhar-certified teachers have open slots this week, and the first trial class is free.

Just reply to this email or message us on WhatsApp and we will book a time that suits you.

Wahy Academy

To stop receiving these emails: {unsubscribe_link}', '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z'),
('01JPH4EMA1L0000000000F0002', 'followup_2', 'marketing', 'Still interested in Quran classes?',
 'Assalamu alaikum {parent_first_name},

We wanted to check in once more. If now is not the right time, no problem at all. Whenever you are ready, reply to this email and we will help you start.

Wahy Academy

To stop receiving these emails: {unsubscribe_link}', '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z'),
('01JPH4EMA1L0000000000F0003', 'payment_link', 'service', 'Your Wahy Academy invoice ({amount})',
 'Assalamu alaikum {parent_first_name},

Your invoice of {amount} is ready. You can pay securely through PayPal here:
{link}

Thank you,
Wahy Academy', '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z'),
('01JPH4EMA1L0000000000F0004', 'overdue_reminder', 'service', 'Payment reminder from Wahy Academy',
 'Assalamu alaikum {parent_first_name},

This is a kind reminder that your invoice of {amount} was due on {due_date}.
{link}

If you already paid, please ignore this message.
Wahy Academy', '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z'),
('01JPH4EMA1L0000000000F0005', 'portal_login', 'service', 'Your Wahy Academy sign-in link',
 'Assalamu alaikum {parent_first_name},

Use this link to open your family page at Wahy Academy. It works once and expires in 30 minutes:
{link}

If you did not ask for it, you can ignore this email.', '2026-11-30T00:00:00.000Z', '2026-11-30T00:00:00.000Z');

-- سجل الإيميلات: مفيش عنوان ولا نص متخزن هنا (بيتقروا وقت الإرسال) ← مفيش عمود شخصي. dedupe_key بيمنع التكرار لو الـ Cron أو الحدث اتعاد.
CREATE TABLE email_log (
  id TEXT PRIMARY KEY CHECK (length(id) = 26),
  family_id TEXT NOT NULL REFERENCES families(id),
  kind TEXT NOT NULL CHECK (kind IN ('followup', 'payment_link', 'overdue_reminder')),
  template_key TEXT NOT NULL CHECK (template_key IN ('followup_1', 'followup_2', 'payment_link', 'overdue_reminder')),
  ref_id TEXT CHECK (ref_id IS NULL OR length(ref_id) = 26),
  dedupe_key TEXT NOT NULL UNIQUE CHECK (length(dedupe_key) BETWEEN 3 AND 100),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'skipped', 'failed')),
  skip_reason TEXT CHECK (skip_reason IS NULL OR skip_reason IN ('opt_out', 'no_email', 'family_closed', 'family_anonymized', 'not_configured', 'disabled', 'stale', 'replied')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TEXT,
  last_error TEXT CHECK (last_error IS NULL OR length(last_error) <= 120),
  external_id TEXT CHECK (external_id IS NULL OR length(external_id) <= 64),
  sent_at TEXT,
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  CHECK ((status = 'skipped') = (skip_reason IS NOT NULL)),
  CHECK ((status = 'sent') = (sent_at IS NOT NULL))
);
CREATE INDEX idx_email_log_family ON email_log (family_id, kind, created_at);
CREATE INDEX idx_email_log_queue ON email_log (status, next_attempt_at, id);

-- ===== بوابة ولي الأمر (وحدة portal — الكاتب الوحيد). مقفولة لحد المراجعة القانونية =====
-- طلب دخول بلينك على الإيميل: التوكن نفسه HMAC على id الطلب (مبيتخزنش)، مرة واحدة وبينتهي بعد ٣٠ دقيقة.
CREATE TABLE portal_logins (
  id TEXT PRIMARY KEY CHECK (length(id) = 26),
  family_id TEXT NOT NULL REFERENCES families(id),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'used', 'expired')),
  expires_at TEXT NOT NULL,
  sent_at TEXT, used_at TEXT,
  error TEXT CHECK (error IS NULL OR length(error) <= 120),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX idx_portal_logins_family ON portal_logins (family_id, created_at);
CREATE TABLE portal_sessions (
  id TEXT PRIMARY KEY CHECK (length(id) = 26),
  family_id TEXT NOT NULL REFERENCES families(id),
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX idx_portal_sessions_family ON portal_sessions (family_id);
CREATE INDEX idx_portal_sessions_expires ON portal_sessions (expires_at);

-- ===== الإعدادات الجديدة بقت قابلة للتعديل من الواجهة (نفس شكل 0088، من غير تعديله) =====
CREATE TABLE settings_change_history_0090 (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id)=26 AND id GLOB '[0-7]*' AND id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*'),
  setting_key TEXT NOT NULL CHECK (setting_key IN ('finance.overdue_grace_days','finance.future_skew_minutes','finance.backdate_days_sales','finance.max_allocations','payment.request_reminder_hours','payment.request_escalation_days','payment.request_late_review_days','academic.capacity_block_percent','subscription.retry_key_retention_hours','notifications.quiet_hours_start','notifications.quiet_hours_end','notifications.max_send_attempts','notifications.retry_backoff_base_minutes','notifications.trial_reminder_24h_lead_hours','notifications.trial_reminder_1h_lead_hours','finance.invoice_discount_cap_bps','finance.invoice_discount_owner_cap_bps','finance.sibling_discount_mode','finance.sibling_discount_bps','finance.sibling_discount_fixed_usd','finance.sibling_discount_fixed_egp','finance.sibling_discount_scope','subscription.pause_reminder_days_before','general.backup_drive_enabled','general.backup_every_days','general.backup_keep_count','crm_sales.reply_sla_minutes','crm_sales.work_start_hour','crm_sales.work_end_hour','crm_sales.referral_ask_cooldown_days','academic.progress_report_good_rating','academic.progress_report_send_days','academic.progress_report_fill_day','integrations.ai_enabled','integrations.ai_daily_neuron_limit','integrations.paylink_auto_on_invoice','integrations.email_payment_link','integrations.email_overdue_reminder','integrations.parent_portal_enabled','crm_sales.email_followup_enabled','crm_sales.email_followup_after_days','crm_sales.email_followup_every_days','crm_sales.email_followup_max','crm_sales.market_canada')),
  old_value_json TEXT NOT NULL CHECK (CASE WHEN json_valid(old_value_json) THEN json_type(old_value_json)='integer' ELSE 0 END),
  new_value_json TEXT NOT NULL CHECK (CASE WHEN json_valid(new_value_json) THEN json_type(new_value_json)='integer' ELSE 0 END),
  changed_by TEXT NOT NULL CHECK (substr(changed_by,1,5)='user:' AND length(trim(substr(changed_by,6)))>0),
  changed_at TEXT NOT NULL CHECK (length(changed_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',changed_at) IS changed_at),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 200 AND length(reason)<=200 AND instr(reason,char(0))=0),
  effective_from TEXT NOT NULL CHECK (effective_from=changed_at),
  CHECK (json_extract(old_value_json,'$')<>json_extract(new_value_json,'$')),
  CHECK (CASE setting_key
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
    ELSE 0 END)
);
INSERT INTO settings_change_history_0090(id,setting_key,old_value_json,new_value_json,changed_by,changed_at,reason,effective_from) SELECT id,setting_key,old_value_json,new_value_json,changed_by,changed_at,reason,effective_from FROM settings_change_history;
DROP TABLE settings_change_history;
ALTER TABLE settings_change_history_0090 RENAME TO settings_change_history;
CREATE INDEX idx_settings_change_history_key_at ON settings_change_history(setting_key,changed_at,id);
CREATE TRIGGER settings_history_no_update BEFORE UPDATE ON settings_change_history
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;
CREATE TRIGGER settings_history_no_delete BEFORE DELETE ON settings_change_history
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;
-- INSERT OR REPLACE must not bypass append-only even when recursive_triggers is off.
CREATE TRIGGER settings_history_no_replace BEFORE INSERT ON settings_change_history
WHEN EXISTS(SELECT 1 FROM settings_change_history WHERE id=NEW.id)
BEGIN SELECT RAISE(ABORT,'settings_history_append_only'); END;
