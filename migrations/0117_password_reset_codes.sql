-- أكواد استعادة كلمة السر لمرة واحدة (تشديد كلود/أحمد ٢ ديسمبر — البند ١):
-- الإدارة مبتحطش كلمة سر لحد؛ بتصدر كود مرة واحدة يتسلّم للشخص نفسه، وهو اللي بيختار كلمة السر.
-- الكود بيتخزن hash بس وبيظهر مرة واحدة لحظة الإصدار. أي استرداد من نفس IP المصدر بيتعلّم وبيترفع تنبيه.
CREATE TABLE password_reset_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  code_hash TEXT NOT NULL,
  issued_by TEXT NOT NULL REFERENCES users(id),
  issuer_session_id TEXT,
  issuer_ip_hash TEXT,
  flagged_redeem INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT
);
CREATE INDEX idx_password_reset_codes_user ON password_reset_codes (user_id, created_at);
CREATE INDEX idx_password_reset_codes_active ON password_reset_codes (user_id) WHERE used_at IS NULL AND revoked_at IS NULL;
