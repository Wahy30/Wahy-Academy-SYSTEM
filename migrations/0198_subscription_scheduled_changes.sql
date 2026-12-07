-- تاريخ السريان المستقبلي (قرار 7 ديسمبر 2026): التغيير أو الإيقاف بيتسجل بتاريخ سريان
-- والـ sweep بيطبقه في يومه. الصف بيفضل موجود بعد التطبيق أو الإلغاء (مفيش حذف) عشان يبان
-- مين جدوله وامتى ومين لغاه.
CREATE TABLE IF NOT EXISTS subscription_scheduled_changes (
  id               TEXT PRIMARY KEY,
  subscription_id  TEXT NOT NULL REFERENCES subscriptions(id),
  kind             TEXT NOT NULL CHECK (kind IN ('change', 'stop')),
  effective_date   TEXT NOT NULL CHECK (effective_date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  payload_json     TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'applied', 'cancelled', 'failed')),
  created_at       TEXT NOT NULL,
  created_by       TEXT NOT NULL,
  applied_at       TEXT,
  applied_subscription_id TEXT,
  cancelled_at     TEXT,
  cancelled_by     TEXT,
  cancel_reason    TEXT,
  failure_reason   TEXT
);

-- صف مجدول واحد لكل اشتراك: تغييران مجدولان في نفس الوقت = تغييرين بيتخانقوا.
CREATE UNIQUE INDEX IF NOT EXISTS ux_ssc_pending
  ON subscription_scheduled_changes(subscription_id) WHERE status = 'scheduled';

CREATE INDEX IF NOT EXISTS ix_ssc_due
  ON subscription_scheduled_changes(status, effective_date);
