-- 0005_auth_users: مهمة ٢ — المستخدمين والجلسات والـ api_tokens وrate limit الدخول + imports (وحدة core).
-- قواعد CLAUDE.md §٦: id ulid · created_at · created_by · updated_at · deleted_at · index على كل FK.
-- ممنوع أي سر بنص صريح: كلمة السر hash (PBKDF2)، سر الـ TOTP مشفر (AES-GCM بمفتاح من secret)، التوكنات hash (SHA-256).

CREATE TABLE users (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  username          TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash     TEXT NOT NULL,                     -- pbkdf2_sha256$<iter>$<salt>$<hash>
  role              TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'marketing', 'sales', 'coordinator', 'teacher')),
  totp_secret_enc   TEXT,                              -- إجباري للمالك والإدارة (بيتفرض وقت الدخول)
  totp_pending_enc  TEXT,                              -- سر التفعيل قبل التأكيد بكود صح
  totp_last_step    INTEGER,                           -- آخر خطوة TOTP اتقبلت — نفس الكود ميتقبلش مرتين
  active            INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  last_login_at     TEXT,
  created_at        TEXT NOT NULL,
  created_by        TEXT,
  updated_at        TEXT NOT NULL,
  deleted_at        TEXT
);
CREATE INDEX idx_users_role ON users (role, active);

CREATE TABLE user_sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users (id),
  token_hash  TEXT NOT NULL UNIQUE,                    -- SHA-256 للتوكن؛ التوكن نفسه في الكوكي بس
  stage       TEXT NOT NULL CHECK (stage IN ('mfa_pending', 'mfa_enroll', 'full')),
  mfa_at      TEXT,                                    -- إمتى عدّى 2FA (NULL لو الدور مش محتاجه ومفعلهوش)
  expires_at  TEXT NOT NULL,
  ip          TEXT,                                    -- SHA-256 للـ IP (مش الـ IP نفسه)
  user_agent  TEXT,
  created_at  TEXT NOT NULL,
  created_by  TEXT,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT                                     -- logout / إلغاء
);
CREATE INDEX idx_user_sessions_user ON user_sessions (user_id);
CREATE INDEX idx_user_sessions_expires ON user_sessions (expires_at);

CREATE TABLE api_tokens (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  token_hash   TEXT NOT NULL UNIQUE,
  scopes       TEXT NOT NULL,                           -- JSON array من Permission
  active       INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at   TEXT NOT NULL,
  created_by   TEXT,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);

-- rate limit الدخول و2FA: المفتاح hash (u:<username> أو ip:<ip>) — مفيش username ولا IP بنص صريح.
CREATE TABLE login_attempts (
  id             TEXT PRIMARY KEY,
  key_hash       TEXT NOT NULL UNIQUE,
  fail_count     INTEGER NOT NULL DEFAULT 0,
  first_fail_at  TEXT NOT NULL,
  locked_until   TEXT,
  created_at     TEXT NOT NULL,
  created_by     TEXT,
  updated_at     TEXT NOT NULL,
  deleted_at     TEXT
);

-- imports (CLAUDE.md §٦) — الجدول بس؛ الاستيراد نفسه مهمة ٨ و١٣.
CREATE TABLE imports (
  id           TEXT PRIMARY KEY,
  type         TEXT NOT NULL,
  filename     TEXT,
  rows_count   INTEGER NOT NULL DEFAULT 0,
  rows_ok      INTEGER NOT NULL DEFAULT 0,
  rows_failed  INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'queued',
  at           TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  created_by   TEXT,
  updated_at   TEXT NOT NULL,
  deleted_at   TEXT
);
CREATE INDEX idx_imports_at ON imports (at);
