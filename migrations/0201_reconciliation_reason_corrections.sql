-- 0201 (٧ ديسمبر ٢٠٢٦): تصحيح أسباب خمس قبولات — append-only (قرار أحمد ٨:٤١ م، الخيار «أ»).
-- المشكلة: أسباب القبول الخمسة على الستيدج كانت نص إنجليزي/اختبار مكرر، والقبول مرساة تدقيق ممنوع تتعدّل.
-- الحل: صف تدقيق **جديد** لكل قبول، `action='reason_correction'` على نفس `acceptance_id`، فيه السبب القديم
-- والجديد ومين عمل التصحيح وامتى. الصف الأصلي في `ledger_reconciliation_acceptances` ما بيتغيّرش ولا بيتشال.
-- النص الجديد بيقول الحقيقة المحاسبية: تاريخ الفاتورة في شهر مقفول، فالقيد اتسجل في أول فترة مفتوحة
-- (١ ديسمبر ٢٠٢٦)، والبند اتراجع واتأكد إن المبلغ صح في الدفتر، واتقبل لإقفال الشهر.
-- المعرّفات دي جايه من أحمد بالاسم على فواتير 00190 · 00191 · 00198 · 00222 · 00227.
-- التصحيح مرة واحدة لكل قبول: لو الصف موجود بالفعل، الـWHERE بيمنع التكرار.
INSERT INTO audit_log (id,user_id,actor,entity,entity_id,action,before_json,after_json,request_id,at,reason)
SELECT lower(hex(randomblob(16))), NULL, a.created_by, 'ledger_reconciliation_acceptances', a.id, 'reason_correction',
  json_object('reason', a.reason),
  json_object(
    'acceptance_id', a.id,
    'source_type', a.source_type,
    'source_id', a.source_id,
    'issue', a.issue,
    'old_reason', a.reason,
    'new_reason', 'تاريخ الفاتورة في شهر مقفول فالقيد اتسجل في أول فترة مفتوحة (١ ديسمبر ٢٠٢٦)، والبند اتراجع واتأكد إن المبلغ صح في الدفتر واتقبل لإقفال الشهر.'
  ),
  NULL, strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  'تصحيح سبب قبول بند مطابقة — النص القديم كان نص اختبار ومش بيوصف الحالة المحاسبية.'
FROM ledger_reconciliation_acceptances a
WHERE a.id IN ('01M97GYXNRQEXJCNX89457CYEZ','01M97HF65JA1S7A2BX6HK84FQW','01M97HF76SE9S7454954QP32JY','01M97HE6ZVVPV8R5W433YHGGH1','01M97HF9PC2XB7ZR6AX63C47VM')
  AND NOT EXISTS (SELECT 1 FROM audit_log l WHERE l.entity='ledger_reconciliation_acceptances' AND l.entity_id=a.id AND l.action='reason_correction');
