-- قرار 7 ديسمبر 2026 (مراجعة عدائية على 0180): الـview بقى أضيق وده صح، لكن سجل التأجيل نفسه بقى هو
-- اللي بيمنع التعارض — فأي سجل مش حقيقي بيغسل فرق. الحراس هنا بتقفل ٣ اختراقات:
-- (١) سجل لزحزحة حصلت في شهر **مفتوح**: كان 0180 بيقبل أي صف في period_locks (ومبتتمسحش أبدًا) أو أي إجراء إقفال،
--     فشهر اتقفل واتفتح تاني كان لسه «أثر قفل». دلوقتي: آخر إجراء على شهر الفاتورة لازم يكون close،
--     وكل الشهور بين التاريخين مقفولة فعليًا (نفس قاعدة الدفعات في 0053 بالحرف).
-- (٢) الباك-فيل كان بيأبّد الغلطة: بقى بيشترط إجراء إقفال + فاعل بشري owner/admin، والصفوف المرفوضة
--     بتظهر في ledger_invoice_deferral_backfill_rejected بدل ما تتسجل بصمت.
-- (٣) قيد اتلغى (عليه قيد عكس) مش دليل: سجل التأجيل عليه مرفوض، والـview مبقاش يقبله كإثبات.
-- الفاعل مطلوب (قرار المالك): اللي أصدر الفاتورة (invoice_issuances.created_by) ويكون owner/admin شغّال.
-- ملاحظة نشر: 0180 و0181 بينزلوا في نفس النشر، فالصفوف الموجودة قبل 0181 كلها باك-فيل 0180 → بتتعلّم backfill=1
-- واللي مش بيستوفي الشروط الجديدة بيتشال هنا قبل ما الحراس تتقفل تاني.
DROP TRIGGER billing_invoice_deferral_no_update;
DROP TRIGGER billing_invoice_deferral_no_delete;
DROP TRIGGER billing_invoice_deferral_no_replace;
DROP TRIGGER billing_invoice_deferral_source;
DROP TRIGGER billing_invoice_deferral_period;
DROP TRIGGER billing_invoice_deferral_lines;
ALTER TABLE invoice_posting_deferrals ADD COLUMN backfill INTEGER NOT NULL DEFAULT 1 CHECK(backfill IN (0,1));

-- الباك-فيل القديم: الصفوف اللي مش بتستوفي الشروط الجديدة بتتشال (مش بتتصلّح ومش بتتسيب).
DELETE FROM invoice_posting_deferrals WHERE rowid IN (
 SELECT d.rowid FROM invoice_posting_deferrals d
 WHERE NOT EXISTS(
  SELECT 1 FROM invoices i JOIN invoice_issuances s ON s.invoice_id=i.id JOIN journal_entries j ON j.id=d.journal_id
   JOIN users u ON 'user:'||u.id=d.created_by
  WHERE i.id=d.invoice_id AND i.deleted_at IS NULL AND i.invoice_date IS d.original_date AND s.created_by IS d.created_by
   AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin')
   AND j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted'
   AND j.currency IS i.currency AND j.reversal_of IS NULL
   AND j.posting_date IS d.posting_date AND j.created_at IS d.created_at
   AND NOT EXISTS(SELECT 1 FROM journal_entries r WHERE r.source_type='journal_reversal' AND r.reversal_of=j.id AND r.status='posted'))
  OR d.period_lock_action_id IS NULL
  OR d.period_lock_action_id IS NOT (SELECT a.id FROM period_lock_actions a WHERE a.period=substr(d.original_date,1,7) ORDER BY a.version DESC LIMIT 1)
  OR NOT EXISTS(SELECT 1 FROM period_lock_actions a WHERE a.id=d.period_lock_action_id AND a.period=substr(d.original_date,1,7) AND a.action='close')
  OR EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(d.posting_date,1,7))
  OR (SELECT COUNT(*) FROM ledger_effective_period_locks l WHERE l.period>=substr(d.original_date,1,7) AND l.period<substr(d.posting_date,1,7))
     <>((CAST(substr(d.posting_date,1,4) AS INTEGER)-CAST(substr(d.original_date,1,4) AS INTEGER))*12+CAST(substr(d.posting_date,6,2) AS INTEGER)-CAST(substr(d.original_date,6,2) AS INTEGER))
);

-- الباك-فيل الصارم: نفس شروط الحراس بالحرف، فمفيش صف يقدر يكسرها (مفيش ABORT للهجرة كلها).
INSERT INTO invoice_posting_deferrals(id,invoice_id,journal_id,original_date,posting_date,reason_code,period_lock_action_id,created_at,created_by,backfill)
SELECT upper(substr(hex(randomblob(16)),1,26)),i.id,j.id,i.invoice_date,j.posting_date,'closed_period_invoice_shift',
 (SELECT a.id FROM period_lock_actions a WHERE a.period=substr(i.invoice_date,1,7) ORDER BY a.version DESC LIMIT 1),
 j.created_at,s.created_by,1
FROM invoices i JOIN journal_entries j ON j.source_id=i.id AND j.source_type='invoice' AND j.posting_kind='issue' AND j.status='posted' AND j.reversal_of IS NULL
 JOIN invoice_issuances s ON s.invoice_id=i.id JOIN users u ON 'user:'||u.id=s.created_by
WHERE i.invoice_date IS NOT NULL AND i.deleted_at IS NULL AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin')
 AND j.posting_date>i.invoice_date AND substr(j.posting_date,9,2)='01' AND j.currency=i.currency
 AND ((CAST(substr(j.posting_date,1,4) AS INTEGER)-CAST(substr(i.invoice_date,1,4) AS INTEGER))*12+CAST(substr(j.posting_date,6,2) AS INTEGER)-CAST(substr(i.invoice_date,6,2) AS INTEGER)) BETWEEN 1 AND 120
 AND NOT EXISTS(SELECT 1 FROM invoice_posting_deferrals d WHERE d.invoice_id=i.id)
 AND NOT EXISTS(SELECT 1 FROM journal_entries r WHERE r.source_type='journal_reversal' AND r.reversal_of=j.id AND r.status='posted')
 AND EXISTS(SELECT 1 FROM period_lock_actions a WHERE a.id=(SELECT b.id FROM period_lock_actions b WHERE b.period=substr(i.invoice_date,1,7) ORDER BY b.version DESC LIMIT 1) AND a.action='close')
 AND NOT EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(j.posting_date,1,7))
 AND (SELECT COUNT(*) FROM ledger_effective_period_locks l WHERE l.period>=substr(i.invoice_date,1,7) AND l.period<substr(j.posting_date,1,7))
     =((CAST(substr(j.posting_date,1,4) AS INTEGER)-CAST(substr(i.invoice_date,1,4) AS INTEGER))*12+CAST(substr(j.posting_date,6,2) AS INTEGER)-CAST(substr(i.invoice_date,6,2) AS INTEGER));

CREATE TRIGGER billing_invoice_deferral_no_update BEFORE UPDATE ON invoice_posting_deferrals
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_immutable'); END;
CREATE TRIGGER billing_invoice_deferral_no_delete BEFORE DELETE ON invoice_posting_deferrals
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_immutable'); END;
CREATE TRIGGER billing_invoice_deferral_no_replace BEFORE INSERT ON invoice_posting_deferrals
WHEN EXISTS(SELECT 1 FROM invoice_posting_deferrals d WHERE d.id=NEW.id OR d.invoice_id=NEW.invoice_id OR d.journal_id=NEW.journal_id)
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_conflict'); END;
-- السجل مربوط بالمستند نفسه وباللي أصدره: نفس الفاتورة، نفس القيد، نفس التاريخين، ونفس لحظة كتابة القيد.
-- الفاعل بشري owner/admin — الترحيل التلقائي (handler:/cron:) مش فاعل، والفاتورة اللي مالهاش مُصدر مسجّل مالهاش سجل.
-- والقيد اللي عليه قيد عكس منشور مش دليل على ترحيل قائم.
CREATE TRIGGER billing_invoice_deferral_source BEFORE INSERT ON invoice_posting_deferrals
WHEN NOT EXISTS(SELECT 1 FROM invoices i JOIN invoice_issuances s ON s.invoice_id=i.id JOIN journal_entries j ON j.id=NEW.journal_id
  JOIN users u ON 'user:'||u.id=NEW.created_by
 WHERE i.id=NEW.invoice_id AND i.deleted_at IS NULL AND i.invoice_date IS NEW.original_date AND s.created_by IS NEW.created_by
  AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin')
  AND j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted' AND j.currency IS i.currency
  AND j.reversal_of IS NULL AND j.posting_date IS NEW.posting_date AND j.created_at IS NEW.created_at
  AND NOT EXISTS(SELECT 1 FROM journal_entries r WHERE r.source_type='journal_reversal' AND r.reversal_of=j.id AND r.status='posted'))
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_conflict'); END;
-- الزحزحة لازم يكون ليها إجراء إقفال حقيقي: آخر إجراء على شهر الفاتورة هو close (لو اتفتح بعدها يبقى مفيش زحزحة)،
-- وكل الشهور بين التاريخين مقفولة فعليًا، وشهر الترحيل مفتوح، والتاريخ مش في المستقبل (تقويم القاهرة صريح).
CREATE TRIGGER billing_invoice_deferral_period BEFORE INSERT ON invoice_posting_deferrals
WHEN (SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc) IS NULL
 OR NEW.posting_date>(SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc)
 OR ((CAST(substr(NEW.posting_date,1,4) AS INTEGER)-CAST(substr(NEW.original_date,1,4) AS INTEGER))*12+CAST(substr(NEW.posting_date,6,2) AS INTEGER)-CAST(substr(NEW.original_date,6,2) AS INTEGER)) NOT BETWEEN 1 AND 120
 OR NEW.period_lock_action_id IS NULL
 OR NEW.period_lock_action_id IS NOT (SELECT a.id FROM period_lock_actions a WHERE a.period=substr(NEW.original_date,1,7) ORDER BY a.version DESC LIMIT 1)
 OR NOT EXISTS(SELECT 1 FROM period_lock_actions a WHERE a.id=NEW.period_lock_action_id AND a.period=substr(NEW.original_date,1,7) AND a.action='close')
 OR EXISTS(SELECT 1 FROM ledger_effective_period_locks l WHERE l.period=substr(NEW.posting_date,1,7))
 OR (SELECT COUNT(*) FROM ledger_effective_period_locks l WHERE l.period>=substr(NEW.original_date,1,7) AND l.period<substr(NEW.posting_date,1,7))
    <>((CAST(substr(NEW.posting_date,1,4) AS INTEGER)-CAST(substr(NEW.original_date,1,4) AS INTEGER))*12+CAST(substr(NEW.posting_date,6,2) AS INTEGER)-CAST(substr(NEW.original_date,6,2) AS INTEGER))
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_conflict'); END;
-- سطور القيد هي سطور الفاتورة المتوقعة نفسها — الزحزحة بتغيّر التاريخ بس، مش المبلغ ولا الحساب.
CREATE TRIGGER billing_invoice_deferral_lines BEFORE INSERT ON invoice_posting_deferrals
WHEN (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>(SELECT COUNT(*) FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=NEW.invoice_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=NEW.invoice_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=NEW.journal_id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL))
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_conflict'); END;

-- تقرير الرصد: تاريخ الترحيل إما تاريخ الفاتورة نفسه، أو زحزحة مسجّلة **بإثباتها** (إجراء إقفال لشهر الفاتورة،
-- فاعل هو اللي أصدرها، وقيد لسه مش متلغي). مفيش اعتماد على حالة القفل النهاردة.
DROP VIEW ledger_legacy_invoice_posting_mismatches;
CREATE VIEW ledger_legacy_invoice_posting_mismatches AS
SELECT j.id AS journal_id,d.id AS source_id FROM journal_entries j JOIN invoices d ON d.id=j.source_id
 WHERE j.source_type='invoice' AND j.source_id=d.id AND j.status='posted'
 AND (j.posting_kind<>'issue' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR (j.posting_date IS NOT COALESCE(d.invoice_date,(SELECT date(d.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE d.created_at>=c.start_utc AND d.created_at<c.end_utc))
     AND NOT EXISTS(SELECT 1 FROM invoice_posting_deferrals x
       JOIN period_lock_actions a ON a.id=x.period_lock_action_id
       JOIN invoice_issuances s ON s.invoice_id=d.id
       WHERE x.invoice_id=d.id AND x.journal_id=j.id
        AND x.original_date IS COALESCE(d.invoice_date,(SELECT date(d.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE d.created_at>=c.start_utc AND d.created_at<c.end_utc))
        AND x.posting_date IS j.posting_date
        AND a.action='close' AND a.period=substr(x.original_date,1,7) AND s.created_by IS x.created_by
        AND NOT EXISTS(SELECT 1 FROM journal_entries r WHERE r.source_type='journal_reversal' AND r.reversal_of=j.id AND r.status='posted')))
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL)));

-- الفواتير اللي اترحّلت في شهر تاني ومفيش ليها سجل تأجيل **ومش مؤهلة** للباك-فيل الصارم: بتظهر للمراجعة بالسبب
-- بدل ما تتسجل بصمت أو تتسيب تعارض من غير تفسير.
CREATE VIEW ledger_invoice_deferral_backfill_rejected AS
SELECT i.id AS invoice_id,j.id AS journal_id,i.invoice_date AS original_date,j.posting_date,
 CASE
  WHEN NOT EXISTS(SELECT 1 FROM invoice_issuances s JOIN users u ON 'user:'||u.id=s.created_by WHERE s.invoice_id=i.id AND u.active=1 AND u.deleted_at IS NULL AND u.role IN ('owner','admin')) THEN 'no_human_issuer'
  WHEN EXISTS(SELECT 1 FROM journal_entries r WHERE r.source_type='journal_reversal' AND r.reversal_of=j.id AND r.status='posted') THEN 'journal_reversed'
  WHEN NOT EXISTS(SELECT 1 FROM period_lock_actions a WHERE a.id=(SELECT b.id FROM period_lock_actions b WHERE b.period=substr(i.invoice_date,1,7) ORDER BY b.version DESC LIMIT 1) AND a.action='close') THEN 'period_open_at_posting'
  ELSE 'incomplete_lock_evidence' END AS reason
FROM invoices i JOIN journal_entries j ON j.source_id=i.id AND j.source_type='invoice' AND j.posting_kind='issue' AND j.status='posted' AND j.reversal_of IS NULL
WHERE i.invoice_date IS NOT NULL AND i.deleted_at IS NULL AND j.posting_date>i.invoice_date AND substr(j.posting_date,9,2)='01'
 AND NOT EXISTS(SELECT 1 FROM invoice_posting_deferrals d WHERE d.invoice_id=i.id);
