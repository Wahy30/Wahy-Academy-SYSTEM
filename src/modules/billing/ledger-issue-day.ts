// حكم الأب ٧ ديسمبر ٢٠٢٦ (8:28:37): البند بينتمي لفترة **المستند** اللي هو عنه — دفعة → الفترة اللي فيها `paid_at`،
// فاتورة → الفترة اللي فيها تاريخ إصدارها. **مش تاريخ الترحيل.** ولو البند مالوش مستند، تاريخ الترحيل.
// والقاعدة: العدّاد والقايمة من نفس المصدر بنفس الفلتر — فالتعبير ده هو المصدر الوحيد للاتنين.
//
// الأداء (سبب رجوع النسخة الأولى): التعبير بيستخدم مرة واحدة كعمود (`issue_day`) وبس.
// ممنوع يتكرر في `ORDER BY` أو في مقارنات متعددة — التقييم لكل صف مرشح هو اللي عدّى مهلة الـstress.
const cairoDayOfCreatedAt = (table: string, idColumn = 'id') => `(SELECT date(x.created_at,printf('%+d minutes',o.offset_minutes)) FROM ${table} x
  JOIN ledger_cairo_utc_offsets_v1 o ON x.created_at>=o.start_utc AND x.created_at<o.end_utc WHERE x.${idColumn}=i.source_id)`;
// الأداء: `ledger_legacy_documents` **view** فوق تلات views تحقّق ثقيلة، فقراءة `instant` منه لكل صف بند
// كانت بتضاعف زمن الفحص (الـstress عدّى مهلة الـ115 ث). القراءة المباشرة من الجدول بمفتاحه الأساسي
// بنفس القيمة (instant = invoices.created_at / payments.paid_at / refunds.created_at حسب تعريف الـview في 0032).
const cairoDayOfInstant = (table: string, column: string) => `(SELECT date(x.${column},printf('%+d minutes',o.offset_minutes)) FROM ${table} x
  JOIN ledger_cairo_utc_offsets_v1 o ON x.${column}>=o.start_utc AND x.${column}<o.end_utc WHERE x.id=i.source_id)`;

/** تاريخ المستند المحاسبي نفسه (تاريخ الإصدار/السداد/الاستحقاق…) — الأوقات UTC واليوم هو يوم القاهرة من جدول التعويضات الرسمي. */
export const DOCUMENT_DAY = `CASE i.source_type
  -- قرار الأب ٧ ديسمبر ٢٠٢٦: تاريخ الفاتورة هو invoice_date — نفس العمود اللي شرط posting_date_mismatch
  -- في 0192 بيقارن بيه (COALESCE بين invoice_date ويوم created_at). قبل كده كان بياخد created_at،
  -- فالشاشة كانت تقول «المستند بتاريخ» وهو تاريخ إنشاء الصف، والبند يتنسب لفترة الإنشاء.
  WHEN 'invoice' THEN COALESCE((SELECT x.invoice_date FROM invoices x WHERE x.id=i.source_id),${cairoDayOfInstant('invoices','created_at')})
  WHEN 'payment' THEN ${cairoDayOfInstant('payments','paid_at')}
  WHEN 'refund' THEN ${cairoDayOfInstant('refunds','created_at')}
  WHEN 'expense' THEN (SELECT x.expense_date FROM expense_history x WHERE x.expense_id=i.source_id ORDER BY x.version DESC LIMIT 1)
  WHEN 'expense_payment' THEN (SELECT x.payment_date FROM expense_payments x WHERE x.id=i.source_id)
  WHEN 'ad_spend' THEN (SELECT x.posting_date FROM ad_spend_postings x WHERE x.id=i.source_id)
  WHEN 'ad_spend_observation' THEN (SELECT x.day FROM ad_spend_observations x WHERE x.id=i.source_id)
  WHEN 'payroll_accrual' THEN (SELECT x.period_end FROM payroll_history x WHERE x.payroll_id=i.source_id AND x.status IN ('confirmed','voided') ORDER BY x.version DESC LIMIT 1)
  WHEN 'payroll_payment' THEN (SELECT x.payment_date FROM payroll_payments x WHERE x.id=i.source_id)
  WHEN 'credit_note' THEN ${cairoDayOfCreatedAt('credit_notes')}
  WHEN 'credit_application' THEN ${cairoDayOfCreatedAt('credit_applications')}
  WHEN 'payment_reversal' THEN ${cairoDayOfCreatedAt('payment_reversal_receipts')}
  WHEN 'refund_cancellation' THEN ${cairoDayOfCreatedAt('refund_cancellation_receipts','refund_id')}
  WHEN 'credit_ledger' THEN ${cairoDayOfCreatedAt('credit_ledger')}
  WHEN 'allocation' THEN ${cairoDayOfCreatedAt('payment_allocations')}
  ELSE NULL END`;

/** يوم البند: تاريخ المستند أولًا، وتاريخ الترحيل بديل لما مفيش مستند. */
export const issueDay = `COALESCE(${DOCUMENT_DAY},(SELECT MIN(j.posting_date) FROM journal_entries j WHERE j.source_type=i.source_type AND j.source_id=i.source_id))`;

/** صفوف الـview مع عمود `issue_day` محسوب مرة واحدة. أي فلتر أو ترتيب بيستخدم `issue_day` من برّه كعمود جاهز. */
export const issueScopeSql = (view: string) =>
  `SELECT i.source_type AS source_type,COALESCE(i.source_id,'') AS source_id,i.issue AS issue,(${issueDay}) AS issue_day FROM ${view} i`;

/** شرط الفترة المشترك بين العدّاد والقايمة: بند من غير تاريخ يفضل يمنع (fail-closed). */
export const PERIOD_SCOPE_SQL = (param: string) => `(?{P} IS NULL OR issue_day IS NULL OR substr(issue_day,1,7)=?{P})`.replaceAll('{P}', param);
