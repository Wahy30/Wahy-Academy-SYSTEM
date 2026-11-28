-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- P03: directory-only mechanism. Keep the 0066 CHECK and all financial foreign keys intact.
ALTER TABLE staff_members ADD COLUMN anonymized_at TEXT CHECK(anonymized_at IS NULL OR (active=0 AND CASE WHEN user_id IS NULL AND teacher_id IS NULL THEN display_label IS '[REDACTED]' ELSE display_label IS NULL END));
CREATE TRIGGER billing_staff_erasure_insert BEFORE INSERT ON staff_members
WHEN NEW.anonymized_at IS NOT NULL
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
CREATE TRIGGER billing_staff_erasure_update BEFORE UPDATE ON staff_members
WHEN OLD.anonymized_at IS NOT NULL OR (NEW.anonymized_at IS NOT NULL AND (
 OLD.active<>0 OR NEW.active<>0 OR NEW.anonymized_at IS NOT NEW.updated_at
 OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.updated_by AND u.active=1 AND u.deleted_at IS NULL AND u.role='owner')
 OR EXISTS(SELECT 1 FROM staff_payroll_state h WHERE h.staff_member_id=OLD.id AND h.status IN ('draft','confirmed'))))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
-- 0067 has no staff settlement adapter; all confirmed rows are conservatively open.
CREATE TRIGGER billing_staff_erasure_payroll_fence BEFORE INSERT ON staff_payroll_history
WHEN NEW.status IN ('draft','confirmed') AND EXISTS(SELECT 1 FROM staff_members s WHERE s.id=NEW.staff_member_id AND s.anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
