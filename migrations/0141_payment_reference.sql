-- 0141: ترقيم المدفوعات {journal}/{year}/{seq} — قرار أحمد (رِلي المنسق 1:22 ص)، على قاعدة أودو:
-- الدفعة بتتعرف برقم قيدها، والعدّاد سنوي مستقل بيتصفّر كل سنة.
-- قبل الميجريشن: المدفوعات مالهاش أي رقم مقروء، فخانات «رقم الدفعة» في عكس الدفعة والمرتجعات كانت بلا قيمة تُكتب.
-- بعده: PAY/2026/00001 للمدفوعات وRPAY/2026/00001 لسجلات المرتجع (نفس منطق RINV للإشعارات الدائنة) —
-- تسلسل مستقل لكل (journal, سنة تاريخ الدفع بتوقيت القاهرة)، متصل بلا فجوات، مرتّب بتاريخ الدفع ثم المعرف.
-- الدفعة المحذوفة (deleted_at) خارج الفهرس الفريد، زي الفاتورة الملغاة في 0140.
-- idempotent بالتتبع: D1 مش بيعيد الميجريشن، وإعادة التشغيل اليدوي بتفشل على مفتاح سجل التدقيق المكرر قبل أي كتابة.
-- before_json في سجل التدقيق = بيانات التراجع اليدوي (المرجع كان NULL لكل صف) — مفيش تراجع آلي.
ALTER TABLE payments ADD COLUMN journal TEXT NOT NULL DEFAULT 'PAY';
ALTER TABLE payments ADD COLUMN reference TEXT;

-- الأرقام بتتحسب مرة واحدة في جدول مؤقت، ومنه سجل التدقيق ثم التحديث (نفس ترتيب 0140).
DROP TABLE IF EXISTS _0141_pay;
CREATE TABLE _0141_pay (id TEXT PRIMARY KEY, journal TEXT NOT NULL, yr TEXT NOT NULL, seq INTEGER NOT NULL);
INSERT INTO _0141_pay (id, journal, yr, seq)
SELECT p.id,
  CASE p.kind WHEN 'refund' THEN 'RPAY' ELSE 'PAY' END AS journal,
  strftime('%Y', datetime(p.paid_at, '+2 hours')) AS yr,
  ROW_NUMBER() OVER (
    PARTITION BY CASE p.kind WHEN 'refund' THEN 'RPAY' ELSE 'PAY' END, strftime('%Y', datetime(p.paid_at, '+2 hours'))
    ORDER BY p.paid_at, p.id
  ) AS seq
FROM payments p;

INSERT INTO audit_log (id, user_id, actor, entity, entity_id, action, before_json, after_json, request_id, at)
SELECT '0141-' || n.id, NULL, 'migration:0141', 'payment_reference', n.id, 'create',
  json_object('journal', NULL, 'reference', NULL),
  json_object('journal', n.journal, 'reference', n.journal || '/' || n.yr || '/' || printf('%05d', n.seq)),
  NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM _0141_pay n;

UPDATE payments SET
  journal = (SELECT n.journal FROM _0141_pay n WHERE n.id = payments.id),
  reference = (SELECT n.journal || '/' || n.yr || '/' || printf('%05d', n.seq) FROM _0141_pay n WHERE n.id = payments.id)
WHERE id IN (SELECT id FROM _0141_pay) AND reference IS NULL;
DROP TABLE _0141_pay;

-- الضمان الصارم: رقم واحد لكل (journal, reference) بين المدفوعات الحية.
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_journal_reference ON payments(journal, reference) WHERE reference IS NOT NULL AND deleted_at IS NULL;

-- عدّاد الفجوات (max - عدد الأرقام المميزة) لكل (journal, سنة): الترقيم المتصل بيدي صفر، وأي رقم مفقود بيظهر.
CREATE VIEW IF NOT EXISTS payment_number_gaps AS
SELECT journal, SUBSTR(reference, INSTR(reference, '/') + 1, 4) AS number_year, COUNT(DISTINCT reference) AS numbered,
  MAX(CAST(SUBSTR(reference, LENGTH(reference) - 4) AS INTEGER)) AS max_seq,
  MAX(CAST(SUBSTR(reference, LENGTH(reference) - 4) AS INTEGER)) - COUNT(DISTINCT reference) AS gaps
FROM payments WHERE reference IS NOT NULL AND deleted_at IS NULL
GROUP BY journal, SUBSTR(reference, INSTR(reference, '/') + 1, 4);
