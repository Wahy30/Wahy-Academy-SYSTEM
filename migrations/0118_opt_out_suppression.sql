-- تشديد الأمان (بند ٢): فصل إيقاف الإعلانات عن إيقاف الرسايل + سجل كبت بالـ hash بيعيش بعد إخفاء الهوية.
-- سجل الكبت مفيهوش أي بيانات مقروءة: sha256 للتطبيع بتاع ميتا (إيميل trim+lower / رقم أرقام بكود الدولة بس).
ALTER TABLE families ADD COLUMN ads_opt_out INTEGER NOT NULL DEFAULT 0;
ALTER TABLE families ADD COLUMN ads_opt_out_at TEXT;

CREATE TABLE opt_out_suppression (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('messages', 'ads')),
  identity_kind TEXT NOT NULL CHECK (identity_kind IN ('phone', 'email')),
  identity_hash TEXT NOT NULL,
  family_id TEXT,
  evidence TEXT,
  lifted_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  UNIQUE (channel, identity_kind, identity_hash)
);
CREATE INDEX idx_opt_out_suppression_active ON opt_out_suppression(identity_hash) WHERE lifted_at IS NULL;
