-- 0087 المرحلة ٢ (أحمد، ٢٩ نوفمبر ٢٠٢٦): المحادثات وrespond.io، الشرائح، تقرير التقدم الشهري، موافقات الآراء، طلب الترشيح، المساعد.
-- قاعدة v2.3: بيانات ربط respond.io بتتحط من شاشة الإعدادات وتتخزن مشفرة بس (v1.)، والمفتاح الرئيسي INTEGRATION_ENC_KEY.
-- مفيش بيانات حقيقية هنا.

-- ===== conversations: بيانات الربط (صف واحد) =====
CREATE TABLE respondio_credentials (
  id TEXT PRIMARY KEY CHECK (id = 'respondio'),
  revision TEXT NOT NULL CHECK (length(revision) = 26),
  api_token_ciphertext TEXT CHECK (api_token_ciphertext IS NULL OR substr(api_token_ciphertext, 1, 3) = 'v1.'),
  webhook_key_ciphertext TEXT CHECK (webhook_key_ciphertext IS NULL OR substr(webhook_key_ciphertext, 1, 3) = 'v1.'),
  channel_id INTEGER CHECK (channel_id IS NULL OR (typeof(channel_id) = 'integer' AND channel_id > 0)),
  business_number TEXT CHECK (business_number IS NULL OR (business_number GLOB '+[1-9]*' AND length(business_number) BETWEEN 8 AND 16)),
  test_job_id TEXT,
  test_status TEXT CHECK (test_status IS NULL OR test_status IN ('testing', 'connected', 'failed')),
  test_error TEXT CHECK (test_error IS NULL OR length(test_error) <= 120),
  tested_at TEXT,
  last_webhook_at TEXT,
  last_webhook_rejected_at TEXT,
  lifecycle_sync INTEGER NOT NULL DEFAULT 0 CHECK (lifecycle_sync IN (0, 1)),
  sending_enabled INTEGER NOT NULL DEFAULT 0 CHECK (sending_enabled IN (0, 1)),
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

-- ===== conversations: قوالب الرسايل (اسم القالب في respond.io/واتساب + التصنيف) =====
CREATE TABLE message_templates (
  id TEXT PRIMARY KEY,
  step_key TEXT NOT NULL CHECK (length(step_key) BETWEEN 1 AND 60),
  category TEXT NOT NULL CHECK (category IN ('marketing', 'utility', 'service')),
  provider_name TEXT CHECK (provider_name IS NULL OR length(provider_name) BETWEEN 1 AND 120),
  language TEXT NOT NULL DEFAULT 'ar' CHECK (length(language) BETWEEN 2 AND 10),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1024),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE UNIQUE INDEX uq_message_templates_step_lang ON message_templates (step_key, language) WHERE deleted_at IS NULL;

-- ===== conversations: الشرائح والإرسال لشريحة (الفلاتر من قائمة ثابتة في الكود — مفيش SQL حر) =====
CREATE TABLE segments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  filter_key TEXT NOT NULL CHECK (filter_key IN ('trial_attended_not_subscribed', 'paused_since', 'stopped_since', 'stage_is')),
  params_json TEXT NOT NULL CHECK (json_valid(params_json) AND json_type(params_json) = 'object'),
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE TABLE broadcasts (
  id TEXT PRIMARY KEY,
  segment_id TEXT NOT NULL REFERENCES segments (id),
  template_id TEXT REFERENCES message_templates (id),
  body TEXT CHECK (body IS NULL OR length(body) BETWEEN 1 AND 1024),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'sending', 'done', 'cancelled')),
  approved_by TEXT,
  approved_at TEXT,
  job_id TEXT,
  recipients_count INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  started_at TEXT,
  finished_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK ((template_id IS NULL) <> (body IS NULL)),
  CHECK (status = 'draft' OR status = 'cancelled' OR approved_by IS NOT NULL)
);
CREATE INDEX idx_broadcasts_segment ON broadcasts (segment_id);
CREATE INDEX idx_broadcasts_template ON broadcasts (template_id);
CREATE INDEX idx_broadcasts_status ON broadcasts (status, created_at);

-- ===== conversations: سجل الرسايل =====
CREATE TABLE message_log (
  id TEXT PRIMARY KEY,
  family_id TEXT REFERENCES families (id),
  phone_e164 TEXT,                 -- شخصي: لحد ما الرسالة تتربط بكارت (وبعدها بيفضل للبحث)
  contact_name TEXT,               -- شخصي: الاسم اللي جه من respond.io
  channel TEXT NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp', 'instagram', 'messenger', 'other')),
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (length(message_type) BETWEEN 1 AND 30),
  body TEXT,                       -- شخصي: نص الرسالة
  template_id TEXT REFERENCES message_templates (id),
  category TEXT CHECK (category IS NULL OR category IN ('marketing', 'utility', 'service')),
  sent_via TEXT NOT NULL CHECK (sent_via IN ('respondio_webhook', 'respondio_inbox', 'system')),
  status TEXT NOT NULL CHECK (status IN ('received', 'queued', 'sent', 'failed', 'blocked')),
  error_code TEXT CHECK (error_code IS NULL OR length(error_code) <= 60),
  business_number TEXT,
  broadcast_id TEXT REFERENCES broadcasts (id),
  at TEXT NOT NULL,
  by_user_id TEXT,
  external_id TEXT,
  provider_contact_id TEXT,
  ad_referral INTEGER NOT NULL DEFAULT 0 CHECK (ad_referral IN (0, 1)),
  ctwa_clid TEXT,                  -- شخصي (نفس ads_attribution)
  ad_id TEXT,
  ad_campaign_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK (direction = 'out' OR status = 'received'),
  CHECK (family_id IS NOT NULL OR phone_e164 IS NOT NULL OR body IS NULL OR body = '[REDACTED]')
);
CREATE UNIQUE INDEX uq_message_log_external ON message_log (external_id) WHERE external_id IS NOT NULL;
CREATE INDEX idx_message_log_family_at ON message_log (family_id, at);
CREATE INDEX idx_message_log_phone ON message_log (phone_e164) WHERE family_id IS NULL;
CREATE INDEX idx_message_log_at ON message_log (at);
CREATE INDEX idx_message_log_broadcast ON message_log (broadcast_id);
CREATE INDEX idx_message_log_template ON message_log (template_id);
CREATE INDEX idx_message_log_status ON message_log (status, created_at) WHERE status = 'queued';
CREATE TRIGGER message_log_family_closed BEFORE INSERT ON message_log
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
CREATE TRIGGER message_log_anonymized_update BEFORE UPDATE ON message_log
WHEN ((NEW.phone_e164 IS NOT NULL AND NEW.phone_e164 <> '[REDACTED]') OR (NEW.contact_name IS NOT NULL AND NEW.contact_name <> '[REDACTED]') OR (NEW.body IS NOT NULL AND NEW.body <> '[REDACTED]') OR (NEW.ctwa_clid IS NOT NULL AND NEW.ctwa_clid <> '[REDACTED]'))
  AND EXISTS (SELECT 1 FROM families WHERE id IN (OLD.family_id, NEW.family_id) AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

-- ===== conversations: الشباك ٢٤/٧٢ و«مستني رد» (cache مشتق من message_log) =====
CREATE TABLE whatsapp_windows (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL UNIQUE REFERENCES families (id),
  last_client_msg_at TEXT,
  last_out_at TEXT,
  window_24h_until TEXT,
  window_72h_until TEXT,
  awaiting_since TEXT,
  escalated_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX idx_whatsapp_windows_awaiting ON whatsapp_windows (awaiting_since) WHERE awaiting_since IS NOT NULL;
CREATE INDEX idx_whatsapp_windows_24h ON whatsapp_windows (window_24h_until);
CREATE TRIGGER whatsapp_windows_family_closed BEFORE INSERT ON whatsapp_windows
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;

CREATE TABLE broadcast_recipients (
  id TEXT PRIMARY KEY,
  broadcast_id TEXT NOT NULL REFERENCES broadcasts (id),
  family_id TEXT NOT NULL REFERENCES families (id),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'skipped', 'failed')),
  skip_reason TEXT CHECK (skip_reason IS NULL OR skip_reason IN ('opt_out', 'window_closed', 'us_marketing_block', 'no_whatsapp', 'family_closed', 'provider_error')),
  message_id TEXT REFERENCES message_log (id),
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE (broadcast_id, family_id),
  CHECK (status <> 'skipped' OR skip_reason IS NOT NULL)
);
CREATE INDEX idx_broadcast_recipients_family ON broadcast_recipients (family_id);
CREATE INDEX idx_broadcast_recipients_status ON broadcast_recipients (broadcast_id, status);
CREATE INDEX idx_broadcast_recipients_message ON broadcast_recipients (message_id);

-- ===== subscriptions: تقرير التقدم الشهري =====
CREATE TABLE progress_reports (
  id TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL REFERENCES subscriptions (id),
  family_id TEXT NOT NULL REFERENCES families (id),
  child_id TEXT NOT NULL REFERENCES children (id),
  teacher_id TEXT NOT NULL REFERENCES teachers (id),
  month TEXT NOT NULL CHECK (month GLOB '[2-9][0-9][0-9][0-9]-[01][0-9]' AND substr(month, 6, 2) BETWEEN '01' AND '12'),
  memorized_from TEXT CHECK (memorized_from IS NULL OR length(memorized_from) <= 80),
  memorized_to TEXT CHECK (memorized_to IS NULL OR length(memorized_to) <= 80),
  level_key TEXT,
  rating INTEGER NOT NULL CHECK (typeof(rating) = 'integer' AND rating BETWEEN 1 AND 5),
  surah_completed INTEGER NOT NULL DEFAULT 0 CHECK (surah_completed IN (0, 1)),
  teacher_notes TEXT CHECK (teacher_notes IS NULL OR length(teacher_notes) <= 1000),
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'reviewed', 'sent')),
  submitted_at TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TEXT,
  sent_to_parent_at TEXT,
  sent_by TEXT,
  message_id TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  UNIQUE (subscription_id, month)
);
CREATE INDEX idx_progress_reports_family ON progress_reports (family_id);
CREATE INDEX idx_progress_reports_child ON progress_reports (child_id);
CREATE INDEX idx_progress_reports_teacher_month ON progress_reports (teacher_id, month);
CREATE INDEX idx_progress_reports_status ON progress_reports (status, submitted_at);
CREATE TRIGGER progress_reports_family_closed BEFORE INSERT ON progress_reports
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
CREATE TRIGGER progress_reports_anonymized_update BEFORE UPDATE ON progress_reports
WHEN ((NEW.teacher_notes IS NOT NULL AND NEW.teacher_notes <> '[REDACTED]'))
  AND EXISTS (SELECT 1 FROM families WHERE id IN (OLD.family_id, NEW.family_id) AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

-- ===== families: طلب الترشيح وموافقات آراء الأهالي =====
CREATE TABLE referral_asks (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families (id),
  trigger TEXT NOT NULL CHECK (trigger IN ('good_progress', 'surah_completed', 'manual')),
  trigger_ref_id TEXT,
  asked_at TEXT NOT NULL,
  asked_by TEXT,
  outcome TEXT NOT NULL DEFAULT 'pending' CHECK (outcome IN ('pending', 'referred', 'declined')),
  outcome_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX idx_referral_asks_family_at ON referral_asks (family_id, asked_at);
CREATE TRIGGER referral_asks_family_closed BEFORE INSERT ON referral_asks
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;

CREATE TABLE testimonial_consents (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families (id),
  scope TEXT NOT NULL CHECK (scope IN ('ads', 'website', 'social')),
  includes_child_media INTEGER NOT NULL DEFAULT 0 CHECK (includes_child_media IN (0, 1)),
  consent_given_at TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('whatsapp', 'call', 'form')),
  evidence_ref TEXT NOT NULL CHECK (length(evidence_ref) BETWEEN 1 AND 500),
  content_ref TEXT CHECK (content_ref IS NULL OR length(content_ref) <= 2000),
  withdrawn_at TEXT,
  withdrawn_by TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX idx_testimonial_consents_family ON testimonial_consents (family_id);
CREATE INDEX idx_testimonial_consents_active ON testimonial_consents (scope, withdrawn_at);
CREATE TRIGGER testimonial_consents_family_closed BEFORE INSERT ON testimonial_consents
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
CREATE TRIGGER testimonial_consents_anonymized_update BEFORE UPDATE ON testimonial_consents
WHEN ((NEW.evidence_ref IS NOT NULL AND NEW.evidence_ref <> '[REDACTED]') OR (NEW.content_ref IS NOT NULL AND NEW.content_ref <> '[REDACTED]'))
  AND EXISTS (SELECT 1 FROM families WHERE id IN (OLD.family_id, NEW.family_id) AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

-- ===== assistant: المسودات والعداد اليومي (Workers AI — مفيش إرسال من غير موافقة بشرية) =====
CREATE TABLE assistant_drafts (
  id TEXT PRIMARY KEY,
  family_id TEXT REFERENCES families (id),
  kind TEXT NOT NULL CHECK (kind IN ('followup', 'weekly_summary')),
  body TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready', 'used', 'dismissed', 'failed')),
  job_id TEXT,
  requested_by TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  CHECK (kind = 'weekly_summary' OR family_id IS NOT NULL)
);
CREATE INDEX idx_assistant_drafts_family ON assistant_drafts (family_id, created_at);
CREATE INDEX idx_assistant_drafts_kind ON assistant_drafts (kind, created_at);
CREATE TRIGGER assistant_drafts_family_closed BEFORE INSERT ON assistant_drafts
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
CREATE TRIGGER assistant_drafts_anonymized_update BEFORE UPDATE ON assistant_drafts
WHEN ((NEW.body IS NOT NULL AND NEW.body <> '[REDACTED]'))
  AND EXISTS (SELECT 1 FROM families WHERE id IN (OLD.family_id, NEW.family_id) AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

CREATE TABLE assistant_usage (
  day TEXT PRIMARY KEY CHECK (day GLOB '[2-9][0-9][0-9][0-9]-[01][0-9]-[0-3][0-9]'),
  neurons INTEGER NOT NULL DEFAULT 0 CHECK (typeof(neurons) = 'integer' AND neurons >= 0),
  calls INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
