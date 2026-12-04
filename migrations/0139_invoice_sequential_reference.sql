-- 0139: ترقيم تسلسلي موحّد لكل سلسلة فواتير (معتمد للتنفيذ على staging — رِلي المنسق 8:03:35 م وتثبيته 9:14:40 م).
-- قبل الميجريشن: المرجع «INV-»+آخر 8 من معرف أول فاتورة مؤكدة في السلسلة (0137). بعده: كل سلسلة رقم واحد
-- تسلسلي INV-00000001..N مرتّب حسب وقت أول فاتورة مؤكدة في السلسلة، وكل فواتير السلسلة والمسودات المتوارثة نفس الرقم.
-- العداد بيزرع نفسه: استعلام MAX في invoice-issuance.ts بيقرأ الأرقام الرقمية المخزنة — فأول إصدار بعد الميجريشن = max+1 من غير أي تغيير كود.
-- المسودات الجديدة تمامًا (سلسلة من غير فاتورة مؤكدة) بتفضل NULL زي ما هي.
-- سجل تدقيق لكل سلسلة (entity=invoice_reference_renumber): before_json فيه المراجع القديمة لكل فاتورة ومسودة — وهي نفسها بيانات التراجع اليدوي لو احتجناه (مفيش تراجع آلي، الميجريشنز أمامية فقط).
-- idempotent بالتتبع: D1 مش بيعيد الميجريشن المتطبقة، وإعادة التشغيل اليدوي بتفشل بأمان في قيد سجل التدقيق المكرر قبل أي كتابة.
DROP TABLE IF EXISTS _0139_rank;
CREATE TABLE _0139_rank (chain_key TEXT PRIMARY KEY, first_at TEXT NOT NULL, seq INTEGER NOT NULL);
-- السلاسل من الفواتير فقط: مفتاح السلسلة = root_id بتاع مسودتها (من أول قيد history مؤكد) أو معرف الفاتورة نفسه لو مفيش history.
-- ترتيب السلاسل بوقت إنشاء أول فاتورة مؤكدة في السلسلة (أو وقت الفاتورة نفسها للسلاسل اليتيمة)، والتعادل بالمفتاح عشان يبقى deterministic.
INSERT INTO _0139_rank (chain_key, first_at, seq)
SELECT chain_key, first_at, ROW_NUMBER() OVER (ORDER BY first_at, chain_key) FROM (
  SELECT k.chain_key AS chain_key,
    COALESCE(
      (SELECT i2.created_at FROM invoice_draft_history c2
        JOIN invoice_drafts d2 ON d2.id=c2.draft_id
        JOIN invoices i2 ON i2.id=c2.invoice_id
       WHERE c2.status='confirmed' AND d2.root_id=k.chain_key
       ORDER BY c2.created_at ASC, c2.id ASC LIMIT 1),
      (SELECT i3.created_at FROM invoices i3 WHERE i3.id=k.chain_key)
    ) AS first_at
  FROM (
    SELECT DISTINCT COALESCE(
      (SELECT d3.root_id FROM invoice_drafts d3
        JOIN invoice_draft_history h3 ON h3.draft_id=d3.id AND h3.status='confirmed'
       WHERE h3.invoice_id=i.id),
      i.id) AS chain_key
    FROM invoices i
  ) k
);
-- سطر تدقيق واحد لكل سلسلة قبل أي تعديل: المراجع القديمة (فواتير + مسودات) والرقم الجديد.
INSERT INTO audit_log (id, user_id, actor, entity, entity_id, action, before_json, after_json, request_id, at)
SELECT '0139-' || r.chain_key, NULL, 'migration:0139', 'invoice_reference_renumber', r.chain_key, 'create',
  json_object(
    'invoices', COALESCE((SELECT json_group_object(i.id, i.reference) FROM invoices i
      WHERE COALESCE((SELECT d3.root_id FROM invoice_drafts d3 JOIN invoice_draft_history h3 ON h3.draft_id=d3.id AND h3.status='confirmed' WHERE h3.invoice_id=i.id), i.id) = r.chain_key), json('{}')),
    'drafts', COALESCE((SELECT json_group_object(d.id, d.reference) FROM invoice_drafts d
      WHERE d.root_id = r.chain_key
        AND EXISTS (SELECT 1 FROM invoice_draft_history c3 JOIN invoice_drafts d3 ON d3.id=c3.draft_id WHERE c3.status='confirmed' AND d3.root_id=d.root_id)), json('{}'))
  ),
  json_object('reference', 'INV-' || printf('%08d', r.seq)),
  NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM _0139_rank r;
-- كل فواتير السلسلة نفس الرقم. الحراس (0035) بيمنعوا تغيير الحالة والحقائق بس — المرجع مسموح.
UPDATE invoices SET reference = 'INV-' || printf('%08d',
  (SELECT r.seq FROM _0139_rank r WHERE r.chain_key = COALESCE(
    (SELECT d3.root_id FROM invoice_drafts d3 JOIN invoice_draft_history h3 ON h3.draft_id=d3.id AND h3.status='confirmed' WHERE h3.invoice_id=invoices.id),
    invoices.id)));
-- المسودات في سلسلة مرحّلة بتوارث الرقم (نفس شرط 0137 بالظبط: قيد مؤكد في نفس الجذر). المسودات الجديدة تمامًا بتفضل NULL.
UPDATE invoice_drafts SET reference = 'INV-' || printf('%08d', (SELECT r.seq FROM _0139_rank r WHERE r.chain_key = invoice_drafts.root_id))
WHERE EXISTS (SELECT 1 FROM _0139_rank r WHERE r.chain_key = invoice_drafts.root_id);
DROP TABLE _0139_rank;
