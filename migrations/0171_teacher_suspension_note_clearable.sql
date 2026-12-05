-- 0171: الملاحظة في سجل تعليق الطوارئ لازم تتمسح عند إخفاء هوية المدرس، والـtrigger في 0170 كان بيرفض أي تعديل عليها.
-- القاعدة: كل الأعمدة الثابتة زي ما هي. المسموح بس:
--   (أ) note تتنقل من نص لـNULL (مسح عند الإخفاء)،
--   (ب) أو رفع التعليق مرة واحدة: lifted_at من NULL لقيمة.
-- أي تعديل تاني (تغيير النص لنص، من NULL لنص، إعادة رفع، إلغاء رفع) لسه بيترفض.
DROP TRIGGER teacher_suspensions_lift_only;
CREATE TRIGGER teacher_suspensions_lift_only BEFORE UPDATE ON teacher_suspensions
WHEN NEW.id IS NOT OLD.id OR NEW.teacher_id IS NOT OLD.teacher_id OR NEW.user_id IS NOT OLD.user_id
  OR NEW.suspended_at IS NOT OLD.suspended_at OR NEW.deleted_at IS NOT OLD.deleted_at
  OR NEW.reason_key IS NOT OLD.reason_key OR NEW.actor IS NOT OLD.actor
  OR (NEW.note IS NOT OLD.note AND NEW.note IS NOT NULL)
  OR (NEW.lifted_at IS NOT OLD.lifted_at AND (OLD.lifted_at IS NOT NULL OR NEW.lifted_at IS NULL))
BEGIN SELECT RAISE(ABORT, 'teacher_suspensions_append_only'); END;
