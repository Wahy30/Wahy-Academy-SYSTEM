-- 0140: ترقيم بشكل أودو {journal}/{year}/{seq} — قرار أحمد (رِلي المنسق 10:18:55 م) واعتماد الخطة وتسجيل الرقم (10:28 م).
-- قبل الميجريشن: مرجع «INV-%08d» (0139). بعده: INV/2026/00001 للفواتير وRINV/2026/00001 للإشعارات الدائنة —
-- تسلسل مستقل لكل (journal, سنة تاريخ الإصدار بتوقيت القاهرة) بيتصفّر كل سنة، والرقم عند الإصدار/التأكيد فقط.
-- التحويل بيحفظ قيمة التسلسل: INV-00000037 → INV/2026/00037 (السنة من تاريخ إنشاء الفاتورة).
-- الإشعارات الدائنة المؤكدة بتترقّم بسنة تأكيدها ومرتبة بوقته؛ مسودات الإشعارات بلا رقم.
-- السنة بتتحسب بتوقيت القاهرة (+2) — كل البيانات الحالية نوفمبر/ديسمبر 2026 فالتعويضة دقيقة (مفيش DST شتاءً).
-- الفهرس الفريد (journal, reference) على المرقّمة غير الملغاة (status<>'void') هو الضمان الصارم — الفاتورة الملغاة بالرجوع
-- لمسودة بتحتفظ برقمها، والبديلة بتوارثه (تصميم 0139 المعتمد)، فالإلغاية خارج الفهرس؛ بين الحية مفيش رقمين متماثلين أبدًا.
-- حارس عدم تعديل الإشعارات (0037) اتراخى بالقدر اللازم فقط: تحديث واحد بيعيّن المرجع من NULL مرة واحدة، وكل الأعمدة التانية ثابتة.
-- العداد بيقرأ أعلى رقم في النطاق (مش الأحدث تاريخًا).
-- سجل تدقيق لكل سلسلة فواتير ولكل إشعار: before_json فيه المراجع القديمة = بيانات التراجع اليدوي (مفيش تراجع آلي).
-- idempotent بالتتبع: D1 مش بيعيد الميجريشن، وإعادة التشغيل اليدوي بتفشل بأمان في مفتاح سجل التدقيق المكرر قبل أي كتابة.
ALTER TABLE invoices ADD COLUMN journal TEXT NOT NULL DEFAULT 'INV';
ALTER TABLE credit_notes ADD COLUMN journal TEXT NOT NULL DEFAULT 'RINV';
ALTER TABLE credit_notes ADD COLUMN reference TEXT;

-- ترخية حارس 0037 بالقدر اللازم: تعيين المرجع مرة واحدة من NULL مع ثبات كل الأعمدة الأخرى؛ أي تعديل تاني لسه ممنوع.
DROP TRIGGER IF EXISTS billing_credit_notes_no_update;
CREATE TRIGGER billing_credit_notes_no_update BEFORE UPDATE ON credit_notes
WHEN NOT (OLD.reference IS NULL AND NEW.reference IS NOT NULL
  AND NEW.id=OLD.id AND NEW.invoice_id=OLD.invoice_id AND NEW.amount=OLD.amount AND NEW.currency=OLD.currency
  AND NEW.reason_code=OLD.reason_code AND NEW.idempotency_key_hash=OLD.idempotency_key_hash
  AND NEW.created_at=OLD.created_at AND NEW.created_by=OLD.created_by AND NEW.journal=OLD.journal)
BEGIN SELECT RAISE(ABORT,'billing_credit_immutable'); END;

-- سطر تدقيق لكل سلسلة فواتير قبل أي تعديل (نفس منطق السلاسل في 0139: جذر المسودة أو معرف الفاتورة لليتيمة).
INSERT INTO audit_log (id, user_id, actor, entity, entity_id, action, before_json, after_json, request_id, at)
SELECT '0140-' || k.chain_key, NULL, 'migration:0140', 'invoice_journal_renumber', k.chain_key, 'create',
  json_object(
    'invoices', COALESCE((SELECT json_group_object(i.id, i.reference) FROM invoices i
      WHERE COALESCE((SELECT d3.root_id FROM invoice_drafts d3 JOIN invoice_draft_history h3 ON h3.draft_id=d3.id AND h3.status='confirmed' WHERE h3.invoice_id=i.id), i.id) = k.chain_key), json('{}')),
    'drafts', COALESCE((SELECT json_group_object(d.id, d.reference) FROM invoice_drafts d
      WHERE d.root_id = k.chain_key
        AND EXISTS (SELECT 1 FROM invoice_draft_history c3 JOIN invoice_drafts d3 ON d3.id=c3.draft_id WHERE c3.status='confirmed' AND d3.root_id=d.root_id)), json('{}'))
  ),
  json_object('reference', 'INV/' || k.yr || '/' || printf('%05d', k.n)),
  NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM (
  SELECT DISTINCT COALESCE(
    (SELECT d3.root_id FROM invoice_drafts d3 JOIN invoice_draft_history h3 ON h3.draft_id=d3.id AND h3.status='confirmed' WHERE h3.invoice_id=i.id),
    i.id) AS chain_key,
    strftime('%Y', datetime(i.created_at, '+2 hours')) AS yr,
    CAST(SUBSTR(i.reference, 5) AS INTEGER) AS n
  FROM invoices i
  WHERE i.reference GLOB 'INV-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
) k;

-- المسودات المتوارثة أولًا (بتقرأ مرجع أول فاتورة مؤكدة في سلسلتها بصيغته القديمة): نفس الرقم بصيغة سلسلتها، والسنة من تاريخ إصدارها.
UPDATE invoice_drafts SET reference = (
  SELECT 'INV/' || strftime('%Y', datetime(i2.created_at, '+2 hours')) || '/' || printf('%05d', CAST(SUBSTR(i2.reference, 5) AS INTEGER))
  FROM invoices i2 WHERE i2.id = (
    SELECT c2.invoice_id FROM invoice_draft_history c2 JOIN invoice_drafts d2 ON d2.id=c2.draft_id
     WHERE c2.status='confirmed' AND d2.root_id=invoice_drafts.root_id
     ORDER BY c2.created_at ASC, c2.id ASC LIMIT 1))
WHERE reference GLOB 'INV-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
  AND EXISTS (SELECT 1 FROM invoice_draft_history c4 JOIN invoice_drafts d4 ON d4.id=c4.draft_id WHERE c4.status='confirmed' AND d4.root_id=invoice_drafts.root_id);

-- تحويل الفواتير: الصيغة الجديدة بالسنة من تاريخ الإصدار، وبنفس قيمة التسلسل القديمة.
UPDATE invoices SET reference = 'INV/' || strftime('%Y', datetime(created_at, '+2 hours')) || '/' || printf('%05d', CAST(SUBSTR(reference, 5) AS INTEGER))
WHERE reference GLOB 'INV-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]';

-- الإشعارات الدائنة المؤكدة: تسلسل لكل سنة تأكيد مرتّب بوقت التأكيد.
DROP TABLE IF EXISTS _0140_cn;
CREATE TABLE _0140_cn (id TEXT PRIMARY KEY, yr TEXT NOT NULL, seq INTEGER NOT NULL);
INSERT INTO _0140_cn (id, yr, seq)
SELECT n.id, strftime('%Y', datetime(h.created_at, '+2 hours')) AS yr,
  ROW_NUMBER() OVER (PARTITION BY strftime('%Y', datetime(h.created_at, '+2 hours')) ORDER BY h.created_at, n.id)
FROM credit_notes n
JOIN credit_note_history h ON h.note_id = n.id AND h.version = 2 AND h.status = 'confirmed';

INSERT INTO audit_log (id, user_id, actor, entity, entity_id, action, before_json, after_json, request_id, at)
SELECT '0140-cn-' || c.id, NULL, 'migration:0140', 'credit_note_journal_renumber', c.id, 'create',
  json_object('reference', NULL),
  json_object('reference', 'RINV/' || c.yr || '/' || printf('%05d', c.seq)),
  NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM _0140_cn c;

UPDATE credit_notes SET reference = 'RINV/' || (SELECT yr FROM _0140_cn WHERE _0140_cn.id = credit_notes.id)
  || '/' || printf('%05d', (SELECT seq FROM _0140_cn WHERE _0140_cn.id = credit_notes.id))
WHERE id IN (SELECT id FROM _0140_cn);
DROP TABLE _0140_cn;

-- الضمان الصارم: رقم واحد لكل (journal, reference) بين الفواتير الحية — الملغاة (void) والمسودات (NULL) خارج الفهرس.
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_journal_reference ON invoices(journal, reference) WHERE reference IS NOT NULL AND status<>'void';
CREATE UNIQUE INDEX IF NOT EXISTS uq_credit_notes_journal_reference ON credit_notes(journal, reference) WHERE reference IS NOT NULL;

-- عدّاد فجوات اختياري (max - عدد الأرقام المميزة) لكل (journal, سنة) من غير عمود مخزن: الملغاة بتحتفظ برقمها
-- والبديلة بتوارثه، فالرقم المستهلك بيتعدّ مرة واحدة (DISTINCT) — الترقيم المتصل بيدي صفر، وأي رقم مفقود بيظهر.
CREATE VIEW IF NOT EXISTS invoice_number_gaps AS
SELECT journal, SUBSTR(reference, 5, 4) AS number_year, COUNT(DISTINCT reference) AS numbered,
  MAX(CAST(SUBSTR(reference, 10) AS INTEGER)) AS max_seq,
  MAX(CAST(SUBSTR(reference, 10) AS INTEGER)) - COUNT(DISTINCT reference) AS gaps
FROM invoices WHERE reference IS NOT NULL
GROUP BY journal, SUBSTR(reference, 5, 4)
UNION ALL
SELECT journal, SUBSTR(reference, 6, 4) AS number_year, COUNT(DISTINCT reference) AS numbered,
  MAX(CAST(SUBSTR(reference, 11) AS INTEGER)) AS max_seq,
  MAX(CAST(SUBSTR(reference, 11) AS INTEGER)) - COUNT(DISTINCT reference) AS gaps
FROM credit_notes WHERE reference IS NOT NULL
GROUP BY journal, SUBSTR(reference, 6, 4);
