-- قرار أحمد 6 ديسمبر 2026 (8:35 م): المحاسب ينشئ المسودة ويطلب الاعتماد، والمالك أو الإدارة يعتمد.
-- طلب الاعتماد بيسجّل مين طلبه وملخص التغيير (حقول المسودة الحالية + الفرق عن النسخة اللي قبلها) عشان شاشة الموافقات تعرضه.
ALTER TABLE finance_approval_requests ADD COLUMN requested_by TEXT;
ALTER TABLE finance_approval_requests ADD COLUMN summary_json TEXT CHECK(summary_json IS NULL OR (json_valid(summary_json) AND length(summary_json)<=4000));

-- المحاسب صانع مسودات بس: يدخل مسودة أو إلغاء. أي صف تأكيد أو ترحيل أو دفع يفضل للمالك والإدارة (التريجرات الأصلية 0037/0041/0043).
-- الدور الفعلي COALESCE(role_key, role) زي باقي الكود بعد 0156 (المحاسب مسجّل role='coordinator' + role_key='accountant').
DROP TRIGGER billing_payroll_documents_actor;
CREATE TRIGGER billing_payroll_documents_actor BEFORE INSERT ON payroll_documents
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND (COALESCE(u.role_key,u.role) IN ('owner','admin') OR COALESCE(u.role_key,u.role)='accountant'))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
DROP TRIGGER billing_payroll_history_actor;
CREATE TRIGGER billing_payroll_history_actor BEFORE INSERT ON payroll_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND (COALESCE(u.role_key,u.role) IN ('owner','admin') OR (COALESCE(u.role_key,u.role)='accountant' AND NEW.status IN ('draft','cancelled'))))
BEGIN SELECT RAISE(ABORT,'billing_payroll_conflict'); END;
DROP TRIGGER billing_expenses_actor;
CREATE TRIGGER billing_expenses_actor BEFORE INSERT ON expenses
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND (COALESCE(u.role_key,u.role) IN ('owner','admin') OR COALESCE(u.role_key,u.role)='accountant'))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
DROP TRIGGER billing_expense_history_actor;
CREATE TRIGGER billing_expense_history_actor BEFORE INSERT ON expense_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND (COALESCE(u.role_key,u.role) IN ('owner','admin') OR (COALESCE(u.role_key,u.role)='accountant' AND NEW.status IN ('draft','cancelled'))))
BEGIN SELECT RAISE(ABORT,'billing_expense_conflict'); END;
DROP TRIGGER billing_credit_note_actor;
CREATE TRIGGER billing_credit_note_actor BEFORE INSERT ON credit_notes
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND (COALESCE(u.role_key,u.role) IN ('owner','admin') OR COALESCE(u.role_key,u.role)='accountant'))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
DROP TRIGGER billing_credit_history_actor;
CREATE TRIGGER billing_credit_history_actor BEFORE INSERT ON credit_note_history
WHEN NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND (COALESCE(u.role_key,u.role) IN ('owner','admin') OR (COALESCE(u.role_key,u.role)='accountant' AND NEW.status IN ('draft','cancelled'))))
BEGIN SELECT RAISE(ABORT,'billing_credit_conflict'); END;
