-- 0009_auth_version: مراجعة الأمان (PR #2–#5) نقطة ٦ — تسجيل دخول شغال ميقدرش يطلّع جلسة بعد reset/إلغاء.
-- users.auth_version بيزيد مع أي إلغاء جلسات (كلمة سر، دور، تعطيل، إعادة ضبط 2FA).
-- الجلسة بتتسجل بالـ version اللي اتقرت وقت الدخول؛ لو اتغير قبل الـ commit ← الـ batch كله يترفض.
-- وقت القراية: الجلسة سارية بس لو نفس الـ version (دفاع تاني).
ALTER TABLE users ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE user_sessions ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER user_sessions_auth_version BEFORE INSERT ON user_sessions
WHEN NOT EXISTS (
  SELECT 1 FROM users u
  WHERE u.id = NEW.user_id AND u.auth_version = NEW.auth_version AND u.active = 1 AND u.deleted_at IS NULL
)
BEGIN SELECT RAISE(ABORT, 'auth_changed'); END;
