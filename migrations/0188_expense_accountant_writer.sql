-- 0188: المحاسب بيسجّل المصروف (قرار ٧ ديسمبر ٢٠٢٦، بند أحمد ٤) — إعادة بناء تريجرين الفاعل بس.
-- المشكلة: `billing_expenses_actor` و`billing_expense_history_actor` (0041_expenses.sql:37,47) شرطهم
-- `u.role IN ('owner','admin')`، والمحاسب مخزّن `role='coordinator'` + `role_key='accountant'`،
-- فالـINSERT بيترفض ويطلع 409 «حد تاني عدّل السجل» وهو ما حدش عدّل حاجة.
-- النطاق: التريجرين دول بس. مفيش أي تريجر أو view تاني بيتغيّر.
-- وكود الخطأ بقى مختلف عن كود التكرار (`billing_expense_conflict`) عشان الفاعل الغلط يطلع 403 عربي
-- بيقول مين المسموح له، مش تعارض.
DROP TRIGGER billing_expenses_actor;
CREATE TRIGGER billing_expenses_actor BEFORE INSERT ON expenses
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL
  AND (u.role IN ('owner','admin') OR (u.role='coordinator' AND u.role_key='accountant')))
BEGIN SELECT RAISE(ABORT,'billing_expense_actor_forbidden'); END;

DROP TRIGGER billing_expense_history_actor;
CREATE TRIGGER billing_expense_history_actor BEFORE INSERT ON expense_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL
  AND (u.role IN ('owner','admin') OR (u.role='coordinator' AND u.role_key='accountant')))
BEGIN SELECT RAISE(ABORT,'billing_expense_actor_forbidden'); END;
