-- 9 ديسمبر 2026 (قرار الأب): المحاسب يأكد الإشعار الدائن — التأكيد مش إنشاء.
-- تريجرات 0037 (`billing_credit_history_actor` و`billing_credit_ledger_actor`) كانت بتسمح بـ
-- role IN ('owner','admin') بس. المحاسب مخزّن role='coordinator' + role_key='accountant'،
-- فالتريجرين كانوا بيرفضوا كتابة سطر الاعتماد ولوت الرصيد ويطلعوا billing_credit_conflict
-- → 409 record_changed عند المستخدم، ومفيش مسار لتأكيد إشعار غير مالك/أدمن.
-- البوابة الجديدة CN (finance-auth) والدور (permissions) بيسمحوا للمحاسب، والتريجرين دول بيوافقوهم.
-- مفيش توسيع لأدوار تانية، ومفيش backfill: ده حارس سلوك مش بيانات.
DROP TRIGGER IF EXISTS billing_credit_history_actor;
CREATE TRIGGER billing_credit_history_actor BEFORE INSERT ON credit_note_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND (u.role IN ('owner','admin') OR u.role_key='accountant'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
DROP TRIGGER IF EXISTS billing_credit_ledger_actor;
CREATE TRIGGER billing_credit_ledger_actor BEFORE INSERT ON credit_ledger
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND (u.role IN ('owner','admin') OR u.role_key='accountant'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
