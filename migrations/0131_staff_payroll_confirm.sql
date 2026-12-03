-- م230 تجهيز — قرارات المنسق الملزمة (رِلي 3:21:01 م) وتأكيداته (3:26:36 م مالك فقط والمحاسب مؤجل لم233، 3:30:40 م محتوى 0068، 3:34:20 م مفاتيح pay_type وجدول الربط).
-- 0067 مطبقة فعلًا على الستيدج والبرودكشن (فحص D1 من المنسق 3:30:40 م)، والـDDL المستلم 3:33:31 م مطابق لملف 0067 حرفيًا.
-- الترقيم 0131 مش 0068: الهجرات بتتطبق بترتيب الاسم على القواعد الجديدة (محلي/CI)، و0074+ موجودين أصلًا — المنسق اتبلغ.
ALTER TABLE staff_payroll_history ADD COLUMN pay_type TEXT NOT NULL DEFAULT 'fixed_salary' CHECK(pay_type IN ('sessions','fixed_salary','commission','bonus'));
-- بند 5: استثناء المالك الوحيد علامة تاريخية على صف الاعتماد نفسه، نطاقها مرتبات العاملين بس.
ALTER TABLE staff_payroll_history ADD COLUMN sole_owner_exception INTEGER CHECK(sole_owner_exception IS NULL OR sole_owner_exception IN (0,1));
-- بند 6+8 (تأكيد 3:34:20 م): التصنيف من (القسم، pay_type) عبر جدول ربط قابل للتوسع بدل عمود واحد على departments.
CREATE TABLE staff_pay_categories (
 department_code TEXT NOT NULL REFERENCES departments(code),
 pay_type TEXT NOT NULL CHECK(pay_type IN ('sessions','fixed_salary','commission','bonus')),
 category_code TEXT NOT NULL REFERENCES financial_categories(code),
 PRIMARY KEY(department_code,pay_type)
);
INSERT INTO staff_pay_categories(department_code,pay_type,category_code)
 SELECT d.code,p.pay_type,d.expense_category_code FROM departments d
 CROSS JOIN (SELECT 'sessions' AS pay_type UNION ALL SELECT 'fixed_salary' UNION ALL SELECT 'commission' UNION ALL SELECT 'bonus') p
 WHERE d.payroll_backend='staff';
-- بند 8: إسقاط منع تشارك التصنيف لـ admin_pay (administration/owners/accountants كلهم مصروف إداري) — باقي التصنيفات بتفضل فريدة.
DROP TRIGGER billing_departments_insert_guard;
CREATE TRIGGER billing_departments_insert_guard BEFORE INSERT ON departments
WHEN NEW.version<>1 OR NEW.created_by<>NEW.updated_by OR NEW.created_at<>NEW.updated_at OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner'))
 OR EXISTS(SELECT 1 FROM departments WHERE code=NEW.code OR (expense_category_code=NEW.expense_category_code AND NEW.expense_category_code<>'admin_pay') OR (payroll_backend='teacher' AND NEW.payroll_backend='teacher'))
 OR NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.expense_category_code AND c.category_type='expense' AND h.active=1 AND a.active=1 AND a.account_type='expense' AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id) AND (NEW.payroll_backend='teacher' OR a.code NOT IN ('ads','teacher_pay')))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
DROP TRIGGER billing_departments_update_guard;
CREATE TRIGGER billing_departments_update_guard BEFORE UPDATE ON departments
WHEN NEW.code<>OLD.code OR NEW.payroll_backend<>OLD.payroll_backend OR NEW.created_at<>OLD.created_at OR NEW.created_by<>OLD.created_by
 OR NEW.version<>OLD.version+1 OR NEW.updated_at<OLD.updated_at OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.updated_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner'))
 OR (NEW.expense_category_code<>OLD.expense_category_code AND NEW.expense_category_code<>'admin_pay' AND EXISTS(SELECT 1 FROM departments WHERE code<>OLD.code AND expense_category_code=NEW.expense_category_code))
 OR NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.expense_category_code AND c.category_type='expense' AND h.active=1 AND a.active=1 AND a.account_type='expense' AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id) AND (NEW.payroll_backend='teacher' OR a.code NOT IN ('ads','teacher_pay')))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
-- إزالة ترايجر السد (3:30:40 م): الاعتماد والعكس بقوا ممكنين ومحروسين بالترايجرز اللي تحت.
DROP TRIGGER billing_staff_payroll_pending_adapter;
-- بند 7: حجز الفترة على (الشخص، pay_type) — الترايجر والخدمة بيتغيروا مع بعض.
DROP TRIGGER billing_staff_payroll_overlap;
CREATE TRIGGER billing_staff_payroll_overlap BEFORE INSERT ON staff_payroll_history
WHEN NEW.status IN ('draft','confirmed') AND EXISTS(SELECT 1 FROM staff_payroll_state h WHERE h.staff_member_id=NEW.staff_member_id AND h.pay_type=NEW.pay_type AND h.payroll_id<>NEW.payroll_id AND h.status IN ('draft','confirmed') AND h.period_start<=NEW.period_end AND h.period_end>=NEW.period_start)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- بند 6: التصنيف في المسودة من جدول الربط (القسم، pay_type) بدل d.expense_category_code.
DROP TRIGGER billing_staff_payroll_draft_member;
CREATE TRIGGER billing_staff_payroll_draft_member BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='draft' AND NOT EXISTS(SELECT 1 FROM staff_members s JOIN departments d ON d.code=s.department_code
 JOIN staff_pay_categories pc ON pc.department_code=d.code AND pc.pay_type=NEW.pay_type AND pc.category_code=NEW.category_code
 WHERE s.id=NEW.staff_member_id AND s.version=NEW.staff_member_version AND s.teacher_id IS NULL AND d.payroll_backend='staff' AND d.active=1
 AND d.code=NEW.department_code AND d.version=NEW.department_version AND d.counts_as_acquisition_cost=NEW.counts_as_acquisition_cost
 AND (s.user_id IS NULL OR EXISTS(SELECT 1 FROM users u WHERE u.id=s.user_id AND u.deleted_at IS NULL))
 AND NOT EXISTS(SELECT 1 FROM teachers t WHERE t.user_id=s.user_id AND t.deleted_at IS NULL))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- حقائق الإلغاء بتقارن pay_type كمان.
DROP TRIGGER billing_staff_payroll_cancel_facts;
CREATE TRIGGER billing_staff_payroll_cancel_facts BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='cancelled' AND (NEW.reason_code IS NULL OR NEW.reason_code NOT IN ('correction','duplicate','incorrect_calculation','retired_category') OR NOT EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.version=NEW.version-1 AND (h.staff_member_id,h.staff_member_version,h.department_code,h.department_version,h.counts_as_acquisition_cost,h.category_code,h.pay_type,h.currency,h.amount,h.period_start,h.period_end) IS (NEW.staff_member_id,NEW.staff_member_version,NEW.department_code,NEW.department_version,NEW.counts_as_acquisition_cost,NEW.category_code,NEW.pay_type,NEW.currency,NEW.amount,NEW.period_start,NEW.period_end)))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- بند 14: قائمة أسباب عكس ثابتة زي الإلغاء، والحقائق بتفضل مطابقة للنسخة المعتمدة.
CREATE TRIGGER billing_staff_payroll_void_facts BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='voided' AND (NEW.reason_code IS NULL OR NEW.reason_code NOT IN ('correction','duplicate','incorrect_calculation','retired_category') OR NOT EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.version=NEW.version-1 AND (h.staff_member_id,h.staff_member_version,h.department_code,h.department_version,h.counts_as_acquisition_cost,h.category_code,h.pay_type,h.currency,h.amount,h.period_start,h.period_end) IS (NEW.staff_member_id,NEW.staff_member_version,NEW.department_code,NEW.department_version,NEW.counts_as_acquisition_cost,NEW.category_code,NEW.pay_type,NEW.currency,NEW.amount,NEW.period_start,NEW.period_end)))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- بند 1+2 (3:26:36 م): الاعتماد والعكس للمالك فقط في الترايجر زي الخدمة. الأدمن مسودة/إلغاء بس. المحاسب يتضاف في م233 لما يبقى فيه محاسب فعلي.
CREATE TRIGGER billing_staff_payroll_settle_owner BEFORE INSERT ON staff_payroll_history
WHEN NEW.status IN ('confirmed','voided') AND NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role='owner')
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- بند 5: ممنوع منشئ المسودة يعتمدها بنفسه، إلا بعلامة استثناء المالك الوحيد المتخزنة على صف الاعتماد.
CREATE TRIGGER billing_staff_payroll_confirm_not_own BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='confirmed' AND COALESCE(NEW.sole_owner_exception,0)=0 AND NEW.created_by=(SELECT h.created_by FROM staff_payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.version=1)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- بند 12: حُراس العضو/القسم/التصنيف بيتراجعوا تاني عند الاعتماد على الحالة الحالية (من غير تثبيت النسخ — الحقائق متجمدة من المسودة).
CREATE TRIGGER billing_staff_payroll_confirm_member BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM staff_members s JOIN departments d ON d.code=s.department_code
 JOIN staff_pay_categories pc ON pc.department_code=d.code AND pc.pay_type=NEW.pay_type AND pc.category_code=NEW.category_code
 WHERE s.id=NEW.staff_member_id AND s.teacher_id IS NULL AND d.payroll_backend='staff' AND d.active=1 AND d.code=NEW.department_code
 AND (s.user_id IS NULL OR EXISTS(SELECT 1 FROM users u WHERE u.id=s.user_id AND u.deleted_at IS NULL))
 AND NOT EXISTS(SELECT 1 FROM teachers t WHERE t.user_id=s.user_id AND t.deleted_at IS NULL))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_confirm_category BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.category_code AND c.category_type='expense' AND a.account_type='expense' AND a.active=1 AND h.active=1 AND a.code NOT IN ('ads','teacher_pay') AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- بند 11: الاعتماد والعكس بيتحققوا من قفل الشهر على تاريخ الترحيل (نفس نمط 0044 بالضبط).
CREATE TRIGGER billing_staff_payroll_posting_open BEFORE INSERT ON staff_payroll_history
WHEN NEW.status IN ('confirmed','voided') AND COALESCE((SELECT a.action FROM period_lock_actions a WHERE a.period=substr(NEW.posting_date,1,7) ORDER BY a.version DESC LIMIT 1),CASE WHEN EXISTS(SELECT 1 FROM period_locks l WHERE l.period=substr(NEW.posting_date,1,7)) THEN 'close' ELSE 'reopen' END)='close'
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- حمايات قيد الاعتماد والعكس (على غرار 0044): القيد لازم يكون استحقاق مرحّل بنفس الحقائق، والعكس قيد عكسي للأصل. جدول مدفوعات العاملين في 0069 (بند 13: ممنوع عكس لو فيه مدفوعات — بيتنفذ معاها).
CREATE TRIGGER billing_staff_payroll_journal_source BEFORE INSERT ON journal_entries
WHEN NEW.source_type='staff_payroll_accrual' AND NOT EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.payroll_id=NEW.source_id AND h.status='draft' AND h.version=(SELECT MAX(x.version) FROM staff_payroll_history x WHERE x.payroll_id=h.payroll_id) AND h.currency=NEW.currency AND NEW.posting_kind='confirm' AND NEW.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'ledger_post_conflict'); END;
CREATE TRIGGER billing_staff_payroll_confirm_header BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_entries j WHERE j.id=NEW.journal_id AND j.source_type='staff_payroll_accrual' AND j.source_id=NEW.payroll_id AND j.posting_kind='confirm' AND j.status='posted' AND j.currency=NEW.currency AND j.posting_date=NEW.posting_date AND j.reversal_of IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_confirm_count BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='confirmed' AND (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>2
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_confirm_expense BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_lines l JOIN financial_category_history h ON h.id=l.category_version_id AND h.account_id=l.account_id JOIN financial_categories c ON c.id=h.category_id WHERE l.entry_id=NEW.journal_id AND h.id=NEW.category_version_id AND c.code=NEW.category_code AND c.category_type='expense' AND l.currency=NEW.currency AND l.debit=NEW.amount AND l.credit=0 AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_confirm_payable BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='confirmed' AND NOT EXISTS(SELECT 1 FROM journal_lines l JOIN ledger_accounts a ON a.id=l.account_id WHERE l.entry_id=NEW.journal_id AND a.code='salary_payable' AND l.category_version_id IS NULL AND l.currency=NEW.currency AND l.debit=0 AND l.credit=NEW.amount AND l.reverses_line_id IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_confirm_not_reversed BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='confirmed' AND EXISTS(SELECT 1 FROM journal_entries j WHERE j.reversal_of=NEW.journal_id)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_void_header BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='voided' AND NOT EXISTS(SELECT 1 FROM staff_payroll_history h JOIN journal_entries original ON original.id=h.journal_id JOIN journal_entries j ON j.id=NEW.journal_id WHERE h.payroll_id=NEW.payroll_id AND h.version=NEW.version-1 AND h.status='confirmed' AND h.category_version_id=NEW.category_version_id AND j.source_type='journal_reversal' AND j.source_id=original.id AND j.posting_kind='reverse' AND j.reversal_of=original.id AND j.status='posted' AND j.currency=NEW.currency AND j.posting_date=NEW.posting_date)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- بند 10: قاعدة منع الإخفاء = وجود رصيد مفتوح (معتمد غير معكوس — مفيش مدفوعات عاملين لسه، فكل معتمد رصيده مفتوح بالكامل)، مش «أي مسودة». المسودة مابتمنعش الإخفاء، وسياج المرتبات بيمنع نسخ draft/confirmed جديدة بعد الإخفاء زي ما هو (الإلغاء مسموح عشان المسودات متتعلقش).
DROP TRIGGER billing_staff_erasure_update;
CREATE TRIGGER billing_staff_erasure_update BEFORE UPDATE ON staff_members
WHEN OLD.anonymized_at IS NOT NULL OR (NEW.anonymized_at IS NOT NULL AND (
 OLD.active<>0 OR NEW.active<>0 OR NEW.anonymized_at IS NOT NEW.updated_at
 OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.updated_by AND u.active=1 AND u.deleted_at IS NULL AND u.role='owner')
 OR EXISTS(SELECT 1 FROM staff_payroll_state h WHERE h.staff_member_id=OLD.id AND h.status='confirmed')))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
