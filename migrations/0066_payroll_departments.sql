-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
-- Directory only; no payroll or ledger activation. Shared admin_pay seed mappings are provisional.
CREATE TABLE departments (
 code TEXT PRIMARY KEY NOT NULL CHECK(length(code) BETWEEN 1 AND 64 AND code NOT GLOB '*[^a-z0-9_]*'),
 label_ar TEXT NOT NULL CHECK(length(label_ar) BETWEEN 1 AND 120 AND trim(label_ar)=label_ar),
 expense_category_code TEXT NOT NULL REFERENCES financial_categories(code) DEFERRABLE INITIALLY DEFERRED,
 counts_as_acquisition_cost INTEGER NOT NULL CHECK(typeof(counts_as_acquisition_cost)='integer' AND counts_as_acquisition_cost IN (0,1)),
 active INTEGER NOT NULL CHECK(typeof(active)='integer' AND active IN (0,1)),
 payroll_backend TEXT NOT NULL CHECK(payroll_backend IN ('teacher','staff')),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL,
 CHECK((payroll_backend='teacher' AND expense_category_code='teacher_pay' AND counts_as_acquisition_cost=0) OR (payroll_backend='staff' AND expense_category_code NOT IN ('ads','teacher_pay')))
);
CREATE UNIQUE INDEX uq_departments_teacher_backend ON departments(payroll_backend) WHERE payroll_backend='teacher';
CREATE INDEX idx_departments_category ON departments(expense_category_code);
-- Every row is an unconfirmed seed; no people or salaries are seeded.
INSERT INTO departments(code,label_ar,expense_category_code,counts_as_acquisition_cost,active,payroll_backend,version,created_at,created_by,updated_at,updated_by) VALUES
 ('administration','الإدارة','admin_pay',0,1,'staff',1,'2026-01-01T00:00:00.000Z','system:unconfirmed_seed','2026-01-01T00:00:00.000Z','system:unconfirmed_seed'),
 ('owners','الملاك','admin_pay',0,1,'staff',1,'2026-01-01T00:00:00.000Z','system:unconfirmed_seed','2026-01-01T00:00:00.000Z','system:unconfirmed_seed'),
 ('accountants','الحسابات','admin_pay',0,1,'staff',1,'2026-01-01T00:00:00.000Z','system:unconfirmed_seed','2026-01-01T00:00:00.000Z','system:unconfirmed_seed'),
 ('marketing','التسويق','marketing',1,1,'staff',1,'2026-01-01T00:00:00.000Z','system:unconfirmed_seed','2026-01-01T00:00:00.000Z','system:unconfirmed_seed'),
 ('sales','المبيعات','commissions',1,1,'staff',1,'2026-01-01T00:00:00.000Z','system:unconfirmed_seed','2026-01-01T00:00:00.000Z','system:unconfirmed_seed'),
 ('teachers','المدرسين','teacher_pay',0,1,'teacher',1,'2026-01-01T00:00:00.000Z','system:unconfirmed_seed','2026-01-01T00:00:00.000Z','system:unconfirmed_seed');
CREATE TABLE staff_members (
 id TEXT PRIMARY KEY NOT NULL, user_id TEXT REFERENCES users(id), teacher_id TEXT REFERENCES teachers(id),
 display_label TEXT CHECK(display_label IS NULL OR (length(display_label) BETWEEN 1 AND 120 AND trim(display_label)=display_label)),
 department_code TEXT NOT NULL REFERENCES departments(code),
 active INTEGER NOT NULL CHECK(typeof(active)='integer' AND active IN (0,1)),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL,
 CHECK((user_id IS NULL AND teacher_id IS NULL AND display_label IS NOT NULL) OR ((user_id IS NOT NULL OR teacher_id IS NOT NULL) AND display_label IS NULL))
);
CREATE UNIQUE INDEX uq_staff_members_user ON staff_members(user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX uq_staff_members_teacher ON staff_members(teacher_id) WHERE teacher_id IS NOT NULL;
CREATE INDEX idx_staff_members_department ON staff_members(department_code,id);
-- Versioned current directory rows: immutable identity/creation facts, no destructive replacement.
CREATE TRIGGER billing_departments_insert_guard BEFORE INSERT ON departments
WHEN NEW.version<>1 OR NEW.created_by<>NEW.updated_by OR NEW.created_at<>NEW.updated_at OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner'))
 OR EXISTS(SELECT 1 FROM departments WHERE code=NEW.code OR expense_category_code=NEW.expense_category_code OR (payroll_backend='teacher' AND NEW.payroll_backend='teacher'))
 OR NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.expense_category_code AND c.category_type='expense' AND h.active=1 AND a.active=1 AND a.account_type='expense' AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id) AND (NEW.payroll_backend='teacher' OR a.code NOT IN ('ads','teacher_pay')))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
CREATE TRIGGER billing_departments_update_guard BEFORE UPDATE ON departments
WHEN NEW.code<>OLD.code OR NEW.payroll_backend<>OLD.payroll_backend OR NEW.created_at<>OLD.created_at OR NEW.created_by<>OLD.created_by
 OR NEW.version<>OLD.version+1 OR NEW.updated_at<OLD.updated_at OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.updated_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner'))
 OR (NEW.expense_category_code<>OLD.expense_category_code AND EXISTS(SELECT 1 FROM departments WHERE code<>OLD.code AND expense_category_code=NEW.expense_category_code))
 OR NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.expense_category_code AND c.category_type='expense' AND h.active=1 AND a.active=1 AND a.account_type='expense' AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id) AND (NEW.payroll_backend='teacher' OR a.code NOT IN ('ads','teacher_pay')))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
CREATE TRIGGER billing_departments_no_delete BEFORE DELETE ON departments
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
CREATE TRIGGER billing_staff_members_insert_guard BEFORE INSERT ON staff_members
WHEN NEW.version<>1 OR NEW.created_by<>NEW.updated_by OR NEW.created_at<>NEW.updated_at OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
 OR EXISTS(SELECT 1 FROM staff_members s WHERE s.id=NEW.id OR s.user_id=NEW.user_id OR s.teacher_id=NEW.teacher_id)
 OR NOT EXISTS(SELECT 1 FROM departments d WHERE d.code=NEW.department_code AND d.active=1 AND ((d.payroll_backend='teacher' AND NEW.teacher_id IS NOT NULL AND EXISTS(SELECT 1 FROM teachers t WHERE t.id=NEW.teacher_id AND t.deleted_at IS NULL AND (NEW.user_id IS NULL OR t.user_id=NEW.user_id) AND NOT EXISTS(SELECT 1 FROM staff_members s WHERE s.id<>NEW.id AND s.user_id=t.user_id))) OR (d.payroll_backend='staff' AND NEW.teacher_id IS NULL AND NOT EXISTS(SELECT 1 FROM teachers t WHERE t.user_id=NEW.user_id AND t.deleted_at IS NULL))) AND (NEW.user_id IS NULL OR EXISTS(SELECT 1 FROM users u WHERE u.id=NEW.user_id AND u.deleted_at IS NULL)))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
CREATE TRIGGER billing_staff_members_update_guard BEFORE UPDATE ON staff_members
WHEN NEW.id<>OLD.id OR NEW.user_id IS NOT OLD.user_id OR NEW.teacher_id IS NOT OLD.teacher_id OR NEW.department_code<>OLD.department_code
 OR NEW.created_at<>OLD.created_at OR NEW.created_by<>OLD.created_by OR NEW.version<>OLD.version+1 OR NEW.updated_at<OLD.updated_at
 OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.updated_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin'))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
CREATE TRIGGER billing_staff_members_no_delete BEFORE DELETE ON staff_members
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
-- A later teacher link must not introduce a second identity. Existing teacher-only paths remain unchanged.
CREATE TRIGGER billing_staff_teacher_insert_guard BEFORE INSERT ON teachers
WHEN NEW.deleted_at IS NULL AND NEW.user_id IS NOT NULL AND EXISTS(SELECT 1 FROM staff_members s WHERE s.user_id=NEW.user_id AND s.teacher_id IS NOT NEW.id)
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
CREATE TRIGGER billing_staff_teacher_link_guard BEFORE UPDATE OF user_id,deleted_at ON teachers
WHEN NEW.deleted_at IS NULL AND (EXISTS(SELECT 1 FROM staff_members s WHERE s.teacher_id=NEW.id AND s.user_id IS NOT NULL AND s.user_id IS NOT NEW.user_id)
 OR (NEW.user_id IS NOT NULL AND EXISTS(SELECT 1 FROM staff_members s WHERE s.user_id=NEW.user_id AND s.teacher_id IS NOT NEW.id)))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
