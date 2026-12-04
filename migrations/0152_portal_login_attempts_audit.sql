-- 0152: حقول «مين وامتى» على جدول محاولات الدخول (قاعدة أحمد ١ ديسمبر: كل سجل بيحمل مين عمله وامتى).
-- الجدول سجل محاولات append-only: التصحيح بيبقى صف جديد، فمحتاج created_* بس + تريجر يمنع التعديل.
ALTER TABLE portal_login_attempts ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
ALTER TABLE portal_login_attempts ADD COLUMN created_by TEXT NOT NULL DEFAULT '';
CREATE TRIGGER portal_login_attempts_append_only BEFORE UPDATE ON portal_login_attempts
BEGIN SELECT RAISE(ABORT, 'portal_login_attempts is append-only'); END;
