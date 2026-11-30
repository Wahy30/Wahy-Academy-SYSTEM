-- المرحلة ٣ (CLAUDE.md §١٠ ميتا): CAPI + الجماهير. وحدة meta هي الكاتب الوحيد للجداول دي.
-- ربط CAPI من شاشة الإعدادات (قاعدة v2.3): التوكن مشفر بس، write-only، للمالك بس.

CREATE TABLE meta_capi_credentials (
  id TEXT PRIMARY KEY CHECK (id = 'meta_capi'),
  revision TEXT NOT NULL CHECK (length(revision) = 26),
  token_ciphertext TEXT CHECK (token_ciphertext IS NULL OR substr(token_ciphertext, 1, 3) = 'v1.'),
  dataset_id TEXT CHECK (dataset_id IS NULL OR (length(dataset_id) BETWEEN 1 AND 32 AND dataset_id NOT GLOB '*[^0-9]*')),
  waba_id TEXT CHECK (waba_id IS NULL OR (length(waba_id) BETWEEN 1 AND 32 AND waba_id NOT GLOB '*[^0-9]*')),
  graph_version TEXT NOT NULL DEFAULT 'v21.0' CHECK (graph_version GLOB 'v[1-9]*.0' AND length(graph_version) BETWEEN 4 AND 6),
  test_event_code TEXT CHECK (test_event_code IS NULL OR (length(test_event_code) BETWEEN 4 AND 40 AND test_event_code NOT GLOB '*[^A-Za-z0-9_]*')),
  capi_enabled INTEGER NOT NULL DEFAULT 0 CHECK (capi_enabled IN (0, 1)),
  ads_only INTEGER NOT NULL DEFAULT 1 CHECK (ads_only IN (0, 1)),
  paid_audience_id TEXT CHECK (paid_audience_id IS NULL OR (length(paid_audience_id) BETWEEN 1 AND 32 AND paid_audience_id NOT GLOB '*[^0-9]*')),
  current_audience_id TEXT CHECK (current_audience_id IS NULL OR (length(current_audience_id) BETWEEN 1 AND 32 AND current_audience_id NOT GLOB '*[^0-9]*')),
  test_job_id TEXT,
  test_status TEXT CHECK (test_status IS NULL OR test_status IN ('testing', 'connected', 'failed')),
  test_error TEXT CHECK (test_error IS NULL OR length(test_error) <= 120),
  tested_at TEXT,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  CHECK (paid_audience_id IS NULL OR current_audience_id IS NULL OR paid_audience_id <> current_audience_id)
);

-- سجل التحويلات اللي بتتبعت لميتا. idempotency_key ثابت لكل (نوع، مصدر) ← نفس الدفعة/المرحلة مبتتبعتش مرتين حتى لو الحدث اتعاد.
-- مفيش أي عمود شخصي: الرقم والإيميل بيتشفروا وقت الإرسال ومبيتخزنوش هنا.
CREATE TABLE meta_events (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id),
  event_key TEXT NOT NULL CHECK (event_key IN ('qualified', 'trial_booked', 'trial_attended', 'paid')),
  source_id TEXT NOT NULL CHECK (length(source_id) BETWEEN 1 AND 64),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 3 AND 100),
  value_minor INTEGER CHECK (value_minor IS NULL OR (typeof(value_minor) = 'integer' AND value_minor >= 0)),
  currency TEXT CHECK (currency IS NULL OR currency IN ('USD', 'EGP')),
  event_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'skipped', 'failed')),
  skip_reason TEXT CHECK (skip_reason IS NULL OR skip_reason IN ('opt_out', 'family_anonymized', 'family_closed', 'not_from_ad', 'no_identity', 'too_old')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TEXT,
  last_error TEXT CHECK (last_error IS NULL OR length(last_error) <= 120),
  sent_name TEXT,
  sent_at TEXT,
  trace_id TEXT,
  test_mode INTEGER NOT NULL DEFAULT 0 CHECK (test_mode IN (0, 1)),
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT,
  CHECK ((event_key = 'paid') = (value_minor IS NOT NULL AND currency IS NOT NULL)),
  CHECK ((status = 'skipped') = (skip_reason IS NOT NULL))
);
CREATE INDEX idx_meta_events_family ON meta_events (family_id);
CREATE INDEX idx_meta_events_queue ON meta_events (status, next_attempt_at, id);
CREATE INDEX idx_meta_events_event_at ON meta_events (event_at);

-- تشغيلات مزامنة الجماهير (مفيش family_id — عدد بس).
CREATE TABLE meta_audience_runs (
  id TEXT PRIMARY KEY,
  audience_key TEXT NOT NULL CHECK (audience_key IN ('paid', 'current')),
  audience_id TEXT NOT NULL CHECK (length(audience_id) BETWEEN 1 AND 32 AND audience_id NOT GLOB '*[^0-9]*'),
  job_id TEXT NOT NULL,
  session_id INTEGER NOT NULL CHECK (typeof(session_id) = 'integer' AND session_id > 0),
  status TEXT NOT NULL CHECK (status IN ('running', 'done', 'failed', 'empty', 'superseded')),
  families_sent INTEGER NOT NULL DEFAULT 0 CHECK (families_sent >= 0),
  error TEXT CHECK (error IS NULL OR length(error) <= 120),
  started_at TEXT NOT NULL, finished_at TEXT,
  created_at TEXT NOT NULL, created_by TEXT, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX idx_meta_audience_runs_key ON meta_audience_runs (audience_key, started_at);
CREATE INDEX idx_meta_audience_runs_job ON meta_audience_runs (job_id);

-- أسماء الأحداث اللي بتتبعت لميتا: المفتاح ثابت في الكود، والاسم من settings `meta.capi.event_names` (لو موجود) وإلا القيمة الافتراضية في الكود.
