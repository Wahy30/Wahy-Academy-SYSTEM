-- م230 تجهيز — قرارات المنسق الملزمة (رِلي 3:21:01 م) وتأكيداته (3:26:36 م مالك فقط والمحاسب مؤجل لم233، 3:30:40 م المحتوى، 3:34:20 م المفاتيح والجدول، 3:39:47 م مراجعة جيميناي العشر — نهائية).
-- 0067 مطبقة فعلًا على الستيدج والبرودكشن (فحص D1 من المنسق 3:30:40 م)، والـDDL المستلم 3:33:31 م مطابق لملف 0067 حرفيًا.
-- الترقيم 0131 مش 0068: الهجرات بتتطبق بترتيب الاسم على القواعد الجديدة (محلي/CI)، و0074+ موجودين أصلًا — المنسق وافق (3:39:32 م).
-- الهجرة دي بتتنفذ قبل نشر الوركر، مش معاه.
-- 1) ADD COLUMN: مفيش CHECK enum ومفيش DEFAULT (مراجعة 1+2): نوع خامس بعدين = صف في staff_pay_categories مش إعادة بناء، وأي INSERT ناسي النوع ميرفضش يتوسم غلط.
--    العمود nullable: صفوف مسودات الـQA القديمة تفضل NULL ومعناها «قديم بلا نوع» — ومش بتتقبل نسخ جديدة (الترايجرات بتطلب نوع)، حتى الإلغاء.
ALTER TABLE staff_payroll_history ADD COLUMN pay_type TEXT;
-- بند 5: استثناء المالك الوحيد علامة تاريخية على صف الاعتماد نفسه، نطاقها مرتبات العاملين بس.
ALTER TABLE staff_payroll_history ADD COLUMN sole_owner_exception INTEGER CHECK(sole_owner_exception IS NULL OR sole_owner_exception IN (0,1));
-- كودكس 3 (رِلي المنسق 3:44:36 م): أثر الاعتماد يفضل ظاهر على آخر حالة حتى بعد الإبطال — مش مدفون في النسخ القديمة بس.
-- كودكس 1 (رِلي المنسق 3:59:22 م): مرجع المصدر الاختياري (مثلًا رقم الدفعة اللي طلعت منها العمولة) بيفرق بين مستحقين بنفس القيمة من مصدرين مختلفين.
ALTER TABLE staff_payroll_history ADD COLUMN source_ref TEXT;
ALTER TABLE staff_payroll_history ADD COLUMN confirmed_at TEXT;
ALTER TABLE staff_payroll_history ADD COLUMN confirmed_by TEXT;
-- 2) جدول الربط (القسم، pay_type) ← التصنيف — مصدر الحقيقة الوحيد للتصنيف (مراجعة 5)، ومُدار بنسخ زي 0066 (مراجعة 6): مالك بس، مفيش حذف، التصنيف مصروف نشط مش ads ولا teacher_pay. الـaudit على تغييراته مع مسار الصيانة في م230/م231.
CREATE TABLE staff_pay_categories (
 department_code TEXT NOT NULL REFERENCES departments(code),
 pay_type TEXT NOT NULL,
 category_code TEXT NOT NULL REFERENCES financial_categories(code),
 version INTEGER NOT NULL CHECK(typeof(version)='integer' AND version BETWEEN 1 AND 9007199254740991),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL,
 PRIMARY KEY(department_code,pay_type)
);
CREATE INDEX idx_staff_pay_categories_department ON staff_pay_categories(department_code);
-- 3) التزريع (مراجعة 9): الواضح بس — إدارة/ملاك/حسابات: مرتب ثابت ومكافأة على admin_pay؛ مبيعات: عمولة على commissions؛ تسويق: مرتب ثابت على تصنيفه الحالي. مفيش صف = مرفوض (fail closed). الإدخال قبل ترايجرات الجدول.
INSERT INTO staff_pay_categories(department_code,pay_type,category_code,version,created_at,created_by,updated_at,updated_by)
 SELECT d.code,'fixed_salary','admin_pay',1,'2026-01-01T00:00:00.000Z','system:unconfirmed_seed','2026-01-01T00:00:00.000Z','system:unconfirmed_seed' FROM departments d WHERE d.code IN ('administration','owners','accountants') AND d.payroll_backend='staff'
 UNION ALL
 SELECT d.code,'bonus','admin_pay',1,'2026-01-01T00:00:00.000Z','system:unconfirmed_seed','2026-01-01T00:00:00.000Z','system:unconfirmed_seed' FROM departments d WHERE d.code IN ('administration','owners','accountants') AND d.payroll_backend='staff'
 UNION ALL
 SELECT d.code,'commission','commissions',1,'2026-01-01T00:00:00.000Z','system:unconfirmed_seed','2026-01-01T00:00:00.000Z','system:unconfirmed_seed' FROM departments d WHERE d.code='sales' AND d.payroll_backend='staff'
 UNION ALL
 SELECT d.code,'fixed_salary',d.expense_category_code,1,'2026-01-01T00:00:00.000Z','system:unconfirmed_seed','2026-01-01T00:00:00.000Z','system:unconfirmed_seed' FROM departments d WHERE d.code='marketing' AND d.payroll_backend='staff';
-- أقسام المتابعة والتنسيق والإشراف مش متزرعة هنا عمدًا (fail closed، كودكس 3 رِلي المنسق 3:59:22 م): مسوداتهم هترفض لحد ما يتعملهم ربط صريح من مسار صيانة الربط اللي بيطلع مع م230/م231 — مش تزريع تلقائي، عشان ميبقاش فيه تصنيف متخمن.
-- 4) ترايجرات جدول الربط (مراجعة 6).
CREATE TRIGGER billing_staff_pay_categories_insert_guard BEFORE INSERT ON staff_pay_categories
WHEN NEW.version<>1 OR NEW.created_by<>NEW.updated_by OR NEW.created_at<>NEW.updated_at
 OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role='owner')
 OR NOT EXISTS(SELECT 1 FROM departments d WHERE d.code=NEW.department_code AND d.payroll_backend='staff')
 OR NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.category_code AND c.category_type='expense' AND a.account_type='expense' AND a.active=1 AND h.active=1 AND a.code NOT IN ('ads','teacher_pay') AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id))
BEGIN SELECT RAISE(ABORT,'billing_staff_pay_categories_conflict'); END;
CREATE TRIGGER billing_staff_pay_categories_update_guard BEFORE UPDATE ON staff_pay_categories
WHEN NEW.department_code<>OLD.department_code OR NEW.pay_type<>OLD.pay_type OR NEW.created_at<>OLD.created_at OR NEW.created_by<>OLD.created_by
 OR NEW.version<>OLD.version+1 OR NEW.updated_at<OLD.updated_at
 OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.updated_by AND u.active=1 AND u.deleted_at IS NULL AND u.role='owner')
 OR NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.category_code AND c.category_type='expense' AND a.account_type='expense' AND a.active=1 AND h.active=1 AND a.code NOT IN ('ads','teacher_pay') AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id))
BEGIN SELECT RAISE(ABORT,'billing_staff_pay_categories_conflict'); END;
CREATE TRIGGER billing_staff_pay_categories_no_delete BEFORE DELETE ON staff_pay_categories
BEGIN SELECT RAISE(ABORT,'billing_staff_pay_categories_conflict'); END;
-- 5) صحة النوع (مراجعة 1+2 + كودكس 1 رِلي المنسق 3:44:36 م): اخترنا «الهجرة تتسامح مع إدخال الوركر القديم فترة الانتقال» لأن نشر الوركر مش في إيدنا (نشره وكيل GitHub) ومش مضمون يتزامن مع الهجرة. الوركر القديم بيكتب مسودات وإلغاءات من غير pay_type، فـNULL مسموح في draft/cancelled بس، وممنوع في confirmed/voided (مالهمش مسار في الوركر القديم أصلًا). النوع لازم يكون له صف ربط للقسم (draft_member/confirm_member بيفرضوا التطابق الكامل على (القسم، النوع، التصنيف)) — وبيفحص بس لما pay_type مش NULL عشان مسودات الوركر القديم تفضل شغالة بنفس دلالات 0067 لحد ما الوركر الجديد ينزل.
CREATE TRIGGER billing_staff_payroll_pay_type_required BEFORE INSERT ON staff_payroll_history
WHEN NEW.pay_type IS NULL AND NEW.status IN ('confirmed','voided')
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- حقائق الإلغاء والعكس بتقارن pay_type بـ IS (آمن مع NULL القديم) — مراجعة 3.
DROP TRIGGER IF EXISTS billing_staff_payroll_cancel_facts;
CREATE TRIGGER billing_staff_payroll_cancel_facts BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='cancelled' AND (NEW.reason_code IS NULL OR NEW.reason_code NOT IN ('correction','duplicate','incorrect_calculation','retired_category') OR NOT EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.version=NEW.version-1 AND (h.staff_member_id,h.staff_member_version,h.department_code,h.department_version,h.counts_as_acquisition_cost,h.category_code,h.pay_type,h.currency,h.amount,h.period_start,h.period_end) IS (NEW.staff_member_id,NEW.staff_member_version,NEW.department_code,NEW.department_version,NEW.counts_as_acquisition_cost,NEW.category_code,NEW.pay_type,NEW.currency,NEW.amount,NEW.period_start,NEW.period_end)))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- بند 14: قائمة أسباب عكس ثابتة زي الإلغاء، والحقائق بتفضل مطابقة للنسخة المعتمدة.
CREATE TRIGGER billing_staff_payroll_void_facts BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='voided' AND (NEW.reason_code IS NULL OR NEW.reason_code NOT IN ('correction','duplicate','incorrect_calculation','retired_category') OR NOT EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.version=NEW.version-1 AND (h.staff_member_id,h.staff_member_version,h.department_code,h.department_version,h.counts_as_acquisition_cost,h.category_code,h.pay_type,h.currency,h.amount,h.period_start,h.period_end) IS (NEW.staff_member_id,NEW.staff_member_version,NEW.department_code,NEW.department_version,NEW.counts_as_acquisition_cost,NEW.category_code,NEW.pay_type,NEW.currency,NEW.amount,NEW.period_start,NEW.period_end)))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- بند 6 + مراجعة 4: التصنيف في المسودة بمساواة صريحة على (القسم، pay_type، التصنيف) من جدول الربط.
DROP TRIGGER IF EXISTS billing_staff_payroll_draft_member;
CREATE TRIGGER billing_staff_payroll_draft_member BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='draft' AND NEW.pay_type IS NOT NULL AND NOT EXISTS(SELECT 1 FROM staff_members s JOIN departments d ON d.code=s.department_code
 JOIN staff_pay_categories pc ON pc.department_code=d.code AND pc.pay_type=NEW.pay_type AND pc.category_code=NEW.category_code
 WHERE s.id=NEW.staff_member_id AND s.version=NEW.staff_member_version AND s.teacher_id IS NULL AND d.payroll_backend='staff' AND d.active=1
 AND d.code=NEW.department_code AND d.version=NEW.department_version AND d.counts_as_acquisition_cost=NEW.counts_as_acquisition_cost
 AND (s.user_id IS NULL OR EXISTS(SELECT 1 FROM users u WHERE u.id=s.user_id AND u.deleted_at IS NULL))
 AND NOT EXISTS(SELECT 1 FROM teachers t WHERE t.user_id=s.user_id AND t.deleted_at IS NULL))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- مراجعة 7: التداخل على sessions و fixed_salary بس، وصفوف NULL القديمة wildcard متداخلة مع أي نوع. bonus/commission مسموح منهم أكتر من واحد، وحمايتهم idempotency + منع التكرار الدقيق.
DROP TRIGGER IF EXISTS billing_staff_payroll_overlap;
CREATE TRIGGER billing_staff_payroll_overlap BEFORE INSERT ON staff_payroll_history
WHEN NEW.status IN ('draft','confirmed') AND EXISTS(SELECT 1 FROM staff_payroll_state h WHERE h.staff_member_id=NEW.staff_member_id AND h.payroll_id<>NEW.payroll_id AND h.status IN ('draft','confirmed') AND h.period_start<=NEW.period_end AND h.period_end>=NEW.period_start AND ((NEW.pay_type IS NULL) OR (NEW.pay_type IN ('sessions','fixed_salary') AND (h.pay_type IS NULL OR h.pay_type=NEW.pay_type))))
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_exact_dup BEFORE INSERT ON staff_payroll_history
WHEN NEW.status IN ('draft','confirmed') AND NEW.pay_type IN ('bonus','commission') AND EXISTS(SELECT 1 FROM staff_payroll_state h WHERE h.staff_member_id=NEW.staff_member_id AND h.payroll_id<>NEW.payroll_id AND h.status IN ('draft','confirmed') AND h.pay_type=NEW.pay_type AND h.period_start=NEW.period_start AND h.period_end=NEW.period_end AND h.amount=NEW.amount AND h.currency=NEW.currency AND h.source_ref IS NEW.source_ref)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- دوت (رِلي المنسق 4:11:23 م): مرجع المصدر لما يتملى لازم يبقى دفعة أو فاتورة حقيقية بنفس العملة — مش نص حر. والمصدر الواحد ميتدفعش عليه استحقاقين لنفس العضو ونفس النوع (bonus/commission).
CREATE TRIGGER billing_staff_payroll_source_ref BEFORE INSERT ON staff_payroll_history
WHEN NEW.source_ref IS NOT NULL AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.id=NEW.source_ref AND p.kind='payment' AND p.currency=NEW.currency AND p.deleted_at IS NULL UNION ALL SELECT 1 FROM invoices i WHERE i.id=NEW.source_ref AND i.currency=NEW.currency AND i.deleted_at IS NULL)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_source_unique BEFORE INSERT ON staff_payroll_history
WHEN NEW.status IN ('draft','confirmed') AND NEW.pay_type IN ('bonus','commission') AND NEW.source_ref IS NOT NULL AND EXISTS(SELECT 1 FROM staff_payroll_state h WHERE h.staff_member_id=NEW.staff_member_id AND h.payroll_id<>NEW.payroll_id AND h.status IN ('draft','confirmed') AND h.pay_type=NEW.pay_type AND h.source_ref IS NEW.source_ref)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE INDEX idx_staff_payroll_member_type_period ON staff_payroll_history(staff_member_id,pay_type,period_start,period_end);
-- بند 1+2 (3:26:36 م): الاعتماد والعكس للمالك فقط في الترايجر زي الخدمة. الأدمن مسودة/إلغاء بس. المحاسب يتضاف في م233 لما يبقى فيه محاسب فعلي.
CREATE TRIGGER billing_staff_payroll_settle_owner BEFORE INSERT ON staff_payroll_history
WHEN NEW.status IN ('confirmed','voided') AND NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role='owner')
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
-- بند 5: ممنوع منشئ المسودة يعتمدها بنفسه، إلا بعلامة استثناء المالك الوحيد المتخزنة على صف الاعتماد.
-- كودكس 2 (رِلي المنسق 3:44:36 م): فحص SOLE_OWNER_SELF_APPROVAL جوه guardDistinctConfirmer نفسه (الترايجر ده) والعلامة على صف الاعتماد نفسه — مش دالة منفصلة تتفحص في confirmPayroll بس. لما خدمة الاعتماد تتبني (م230) تحافظ على نفس المكان.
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
CREATE TRIGGER billing_staff_payroll_confirm_stamp BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='confirmed' AND (NEW.confirmed_at IS NULL OR NEW.confirmed_by IS NULL OR NEW.confirmed_at<>NEW.created_at OR NEW.confirmed_by<>NEW.created_by)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
CREATE TRIGGER billing_staff_payroll_void_keeps_confirm BEFORE INSERT ON staff_payroll_history
WHEN NEW.status='voided' AND NOT EXISTS(SELECT 1 FROM staff_payroll_history h WHERE h.payroll_id=NEW.payroll_id AND h.version=NEW.version-1 AND h.status='confirmed' AND h.confirmed_at IS NOT NULL AND h.confirmed_at=NEW.confirmed_at AND h.confirmed_by=NEW.confirmed_by)
BEGIN SELECT RAISE(ABORT,'billing_staff_payroll_conflict'); END;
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
DROP TRIGGER IF EXISTS billing_staff_erasure_update;
CREATE TRIGGER billing_staff_erasure_update BEFORE UPDATE ON staff_members
WHEN OLD.anonymized_at IS NOT NULL OR (NEW.anonymized_at IS NOT NULL AND (
 OLD.active<>0 OR NEW.active<>0 OR NEW.anonymized_at IS NOT NEW.updated_at
 OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.updated_by AND u.active=1 AND u.deleted_at IS NULL AND u.role='owner')
 OR EXISTS(SELECT 1 FROM staff_payroll_state h WHERE h.staff_member_id=OLD.id AND h.status='confirmed')))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
-- بند 8 + مراجعة 8: ترايجرات الأقسام بنفس شروطها حرفيًا، بس منع تشارك التصنيف اتشال لـ admin_pay (الإدارة/الملاك/الحسابات كلهم مصروف إداري) — باقي التصنيفات فريدة.
-- مراجعة 5: وعمود expense_category_code بقى legacy متجمد — ممنوع تعديله لقسم له صفوف ربط.
DROP TRIGGER IF EXISTS billing_departments_insert_guard;
CREATE TRIGGER billing_departments_insert_guard BEFORE INSERT ON departments
WHEN NEW.version<>1 OR NEW.created_by<>NEW.updated_by OR NEW.created_at<>NEW.updated_at OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.created_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner'))
 OR EXISTS(SELECT 1 FROM departments WHERE code=NEW.code OR (expense_category_code=NEW.expense_category_code AND NEW.expense_category_code<>'admin_pay') OR (payroll_backend='teacher' AND NEW.payroll_backend='teacher'))
 OR NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.expense_category_code AND c.category_type='expense' AND h.active=1 AND a.active=1 AND a.account_type='expense' AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id) AND (NEW.payroll_backend='teacher' OR a.code NOT IN ('ads','teacher_pay')))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
DROP TRIGGER IF EXISTS billing_departments_update_guard;
CREATE TRIGGER billing_departments_update_guard BEFORE UPDATE ON departments
WHEN NEW.code<>OLD.code OR NEW.payroll_backend<>OLD.payroll_backend OR NEW.created_at<>OLD.created_at OR NEW.created_by<>OLD.created_by
 OR NEW.version<>OLD.version+1 OR NEW.updated_at<OLD.updated_at OR NOT EXISTS(SELECT 1 FROM users u WHERE 'user:'||u.id=NEW.updated_by AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner'))
 OR (NEW.expense_category_code<>OLD.expense_category_code AND EXISTS(SELECT 1 FROM staff_pay_categories pc WHERE pc.department_code=OLD.code))
 OR (NEW.expense_category_code<>OLD.expense_category_code AND NEW.expense_category_code<>'admin_pay' AND EXISTS(SELECT 1 FROM departments WHERE code<>OLD.code AND expense_category_code=NEW.expense_category_code))
 OR NOT EXISTS(SELECT 1 FROM financial_categories c JOIN financial_category_history h ON h.category_id=c.id JOIN ledger_accounts a ON a.id=h.account_id WHERE c.code=NEW.expense_category_code AND c.category_type='expense' AND h.active=1 AND a.active=1 AND a.account_type='expense' AND h.version=(SELECT MAX(x.version) FROM financial_category_history x WHERE x.category_id=c.id) AND (NEW.payroll_backend='teacher' OR a.code NOT IN ('ads','teacher_pay')))
BEGIN SELECT RAISE(ABORT,'billing_department_conflict'); END;
-- إزالة ترايجر السد (3:30:40 م): الاعتماد والعكس بقوا ممكنين ومحروسين بالترايجرز اللي فوق.
DROP TRIGGER IF EXISTS billing_staff_payroll_pending_adapter;
