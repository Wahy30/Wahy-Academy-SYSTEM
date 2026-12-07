-- قرار 7 ديسمبر 2026 (مراجعة أودو 19، البند د/هـ): إثبات زحزحة قيد الفاتورة هو **سجل التأجيل** نفسه،
-- مش حالة القفل الحالية. المشكلة: 0161 كان بيسمح بالزحزحة لو فيه قفل **دلوقتي** بين شهر الفاتورة وشهر الترحيل.
-- فلما شهر اتقفل واتفتح تاني، القيد اللي اتزحزح بشكل مشروع وقتها بقى «تعارض» من غير ما حد يلمسه.
-- نفس المستند مقبول النهاردة ومرفوض بكرة = عيب تعريف مش عيب بيانات.
-- الحل: سجل تأجيل غير قابل للتغيير (زي payment_posting_deferrals) بيتكتب وقت الترحيل، والـview بيقارن بيه.
-- اللي بيمنع الغلط فعلًا: المبلغ والعملة والطرف والحساب (في الـviews التانية). التاريخ بقى إثبات، مش شرط.
CREATE TABLE invoice_posting_deferrals (
 id TEXT PRIMARY KEY NOT NULL,
 invoice_id TEXT NOT NULL UNIQUE REFERENCES invoices(id),
 journal_id TEXT NOT NULL UNIQUE REFERENCES journal_entries(id),
 original_date TEXT NOT NULL CHECK(date(original_date,'+0 days') IS original_date),
 posting_date TEXT NOT NULL CHECK(date(posting_date,'+0 days') IS posting_date AND substr(posting_date,9,2)='01' AND substr(posting_date,1,7)>substr(original_date,1,7)),
 reason_code TEXT NOT NULL CHECK(reason_code='closed_period_invoice_shift'),
 period_lock_action_id TEXT REFERENCES period_lock_actions(id),
 created_at TEXT NOT NULL CHECK(length(created_at)=24 AND strftime('%Y-%m-%dT%H:%M:%fZ',created_at) IS created_at),
 created_by TEXT NOT NULL
);
CREATE TRIGGER billing_invoice_deferral_no_update BEFORE UPDATE ON invoice_posting_deferrals
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_immutable'); END;
CREATE TRIGGER billing_invoice_deferral_no_delete BEFORE DELETE ON invoice_posting_deferrals
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_immutable'); END;
CREATE TRIGGER billing_invoice_deferral_no_replace BEFORE INSERT ON invoice_posting_deferrals
WHEN EXISTS(SELECT 1 FROM invoice_posting_deferrals d WHERE d.id=NEW.id OR d.invoice_id=NEW.invoice_id OR d.journal_id=NEW.journal_id)
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_conflict'); END;
-- السجل مربوط بالمستند نفسه: نفس الفاتورة، نفس القيد، نفس التاريخين، ونفس كاتب القيد ولحظته.
-- كاتب السجل هو كاتب القيد بالحرف (مش شرط يكون مستخدم: الترحيل التلقائي بيتكتب باسم الخدمة زي القيد نفسه).
CREATE TRIGGER billing_invoice_deferral_source BEFORE INSERT ON invoice_posting_deferrals
WHEN NOT EXISTS(SELECT 1 FROM invoices i JOIN journal_entries j ON j.id=NEW.journal_id
 WHERE i.id=NEW.invoice_id AND i.deleted_at IS NULL AND i.invoice_date IS NEW.original_date
 AND j.source_type='invoice' AND j.source_id=i.id AND j.posting_kind='issue' AND j.status='posted' AND j.currency=i.currency AND j.reversal_of IS NULL
 AND j.posting_date=NEW.posting_date AND j.created_at=NEW.created_at AND j.created_by=NEW.created_by)
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_conflict'); END;
-- الزحزحة لازم يكون ليها أثر قفل **ثابت** في الفترة بين تاريخ الفاتورة وشهر الترحيل (قفل خام أو إجراء إقفال).
-- الأثر ده مش بيتغير لما الشهر يتفتح تاني، فالسجل بيفضل صحيح.
CREATE TRIGGER billing_invoice_deferral_period BEFORE INSERT ON invoice_posting_deferrals
WHEN ((CAST(substr(NEW.posting_date,1,4) AS INTEGER)-CAST(substr(NEW.original_date,1,4) AS INTEGER))*12+CAST(substr(NEW.posting_date,6,2) AS INTEGER)-CAST(substr(NEW.original_date,6,2) AS INTEGER)) NOT BETWEEN 1 AND 120
 OR NEW.posting_date>(SELECT date(NEW.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE NEW.created_at>=c.start_utc AND NEW.created_at<c.end_utc)
 OR NOT (EXISTS(SELECT 1 FROM period_locks l WHERE l.period>=substr(NEW.original_date,1,7) AND l.period<substr(NEW.posting_date,1,7))
   OR EXISTS(SELECT 1 FROM period_lock_actions a WHERE a.action='close' AND a.period>=substr(NEW.original_date,1,7) AND a.period<substr(NEW.posting_date,1,7)))
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_conflict'); END;
-- سطور القيد هي سطور الفاتورة المتوقعة نفسها — الزحزحة بتغيّر التاريخ بس، مش المبلغ ولا الحساب.
CREATE TRIGGER billing_invoice_deferral_lines BEFORE INSERT ON invoice_posting_deferrals
WHEN (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=NEW.journal_id)<>(SELECT COUNT(*) FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=NEW.invoice_id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=NEW.invoice_id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=NEW.journal_id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL))
BEGIN SELECT RAISE(ABORT,'billing_invoice_deferral_conflict'); END;

-- القيود اللي اتزحزحت قبل السجل ده (تاريخ ترحيلها أول الشهر اللي بعد شهر الفاتورة، وفيه أثر قفل في النص)
-- بتتسجل مرة واحدة عشان المطابقة تبقى على نفس القاعدة من غير الاعتماد على حالة القفل الحالية.
INSERT INTO invoice_posting_deferrals(id,invoice_id,journal_id,original_date,posting_date,reason_code,period_lock_action_id,created_at,created_by)
SELECT upper(substr(hex(randomblob(16)),1,26)),i.id,j.id,i.invoice_date,j.posting_date,'closed_period_invoice_shift',
 (SELECT a.id FROM period_lock_actions a WHERE a.action='close' AND a.period>=substr(i.invoice_date,1,7) AND a.period<substr(j.posting_date,1,7) ORDER BY a.period DESC,a.version DESC LIMIT 1),
 j.created_at,j.created_by
FROM invoices i JOIN journal_entries j ON j.source_id=i.id
WHERE i.invoice_date IS NOT NULL AND i.deleted_at IS NULL
 AND j.source_type='invoice' AND j.posting_kind='issue' AND j.status='posted' AND j.reversal_of IS NULL
 AND j.posting_date>i.invoice_date AND substr(j.posting_date,9,2)='01'
 AND ((CAST(substr(j.posting_date,1,4) AS INTEGER)-CAST(substr(i.invoice_date,1,4) AS INTEGER))*12+CAST(substr(j.posting_date,6,2) AS INTEGER)-CAST(substr(i.invoice_date,6,2) AS INTEGER)) BETWEEN 1 AND 120
 AND NOT EXISTS(SELECT 1 FROM invoice_posting_deferrals d WHERE d.invoice_id=i.id)
 AND (EXISTS(SELECT 1 FROM period_locks l WHERE l.period>=substr(i.invoice_date,1,7) AND l.period<substr(j.posting_date,1,7))
   OR EXISTS(SELECT 1 FROM period_lock_actions a WHERE a.action='close' AND a.period>=substr(i.invoice_date,1,7) AND a.period<substr(j.posting_date,1,7)));

-- تقرير الرصد: تاريخ الترحيل إما تاريخ الفاتورة نفسه، أو زحزحة مسجّلة في سجل التأجيل لنفس القيد بنفس التاريخين.
-- مفيش أي اعتماد على ledger_effective_period_locks هنا: حالة القفل النهاردة مش دليل على واقعة حصلت قبل كده.
DROP VIEW ledger_legacy_invoice_posting_mismatches;
CREATE VIEW ledger_legacy_invoice_posting_mismatches AS
SELECT j.id AS journal_id,d.id AS source_id FROM journal_entries j JOIN invoices d ON d.id=j.source_id
 WHERE j.source_type='invoice' AND j.source_id=d.id AND j.status='posted'
 AND (j.posting_kind<>'issue' OR j.currency<>d.currency OR j.reversal_of IS NOT NULL
 OR (j.posting_date IS NOT COALESCE(d.invoice_date,(SELECT date(d.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE d.created_at>=c.start_utc AND d.created_at<c.end_utc))
     AND NOT EXISTS(SELECT 1 FROM invoice_posting_deferrals x WHERE x.invoice_id=d.id AND x.journal_id=j.id AND x.original_date IS COALESCE(d.invoice_date,(SELECT date(d.created_at,printf('%+d minutes',c.offset_minutes)) FROM ledger_cairo_utc_offsets_v1 c WHERE d.created_at>=c.start_utc AND d.created_at<c.end_utc)) AND x.posting_date IS j.posting_date))
 OR (SELECT COUNT(*) FROM journal_lines l WHERE l.entry_id=j.id)<>(SELECT COUNT(*) FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.id)
 OR EXISTS(SELECT 1 FROM ledger_legacy_invoice_expected_lines e WHERE e.source_id=d.id AND NOT EXISTS(
 SELECT 1 FROM ledger_legacy_actual_lines l WHERE l.entry_id=j.id AND l.currency=e.currency AND l.role_code=e.role_code AND l.is_category=e.is_category AND l.debit=e.debit AND l.credit=e.credit AND l.mapping_valid=1 AND l.reverses_line_id IS NULL)));
