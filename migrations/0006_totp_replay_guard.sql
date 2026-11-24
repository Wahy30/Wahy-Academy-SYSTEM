-- 0006_totp_replay_guard: مراجعة PR #3 نقطة ٢ — نفس كود الـ TOTP ميتقبلش مرتين حتى لو طلبين متوازيين.
-- الخطوة المقبولة لازم تزيد دايمًا. أي UPDATE بخطوة ≤ القديمة بيرمي ABORT، فالـ db.batch() كله بيترفض ذريًا
-- (مفيش جلسة ولا audit ولا أي تغيير). الرجوع لـ NULL (إعادة ضبط 2FA) مسموح.
CREATE TRIGGER users_totp_step_monotonic BEFORE UPDATE OF totp_last_step ON users
WHEN NEW.totp_last_step IS NOT NULL AND OLD.totp_last_step IS NOT NULL AND NEW.totp_last_step <= OLD.totp_last_step
BEGIN SELECT RAISE(ABORT, 'totp_replay'); END;
