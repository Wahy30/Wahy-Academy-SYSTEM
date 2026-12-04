-- 0132: مرتجع الرصيد بعد عكس-لرصيد كان يتحسب invalid_source وبيعطّل قفل الشهور (رِلي المنسق 3:51:27 م، تأكيد الاستعلامات 4:05:41 م — المرتجع 01M8XY7VYW7KESYGSXVWQB5MDR على الستيدج).
-- السبب: شرط «مفيش عكس دفعة» في ledger_legacy_refund_facts (0038:373) اتكتب قبل مرتجعات الرصيد، وكان بيرفض أي مرتجع على دفعة متعكسة حتى لو المرتجع رصيدي (credit_lot_id) وساحب من الرصيد مش من كاش الدفعة.
-- الإصلاح: المنع يفضل للمرتجع الكاش على دفعة متعكسة (مفيش كاش يترجع)، ويترفّع عن مرتجع الرصيد. باقي الشروط زي ما هي بالظبط.
DROP VIEW ledger_legacy_refund_facts;
CREATE VIEW ledger_legacy_refund_facts AS
SELECT r.id AS source_id,r.currency,r.created_at AS instant,r.amount,r.amount AS gross,0 AS discount,
 CASE
 WHEN (length(r.id)=26) IS NOT TRUE THEN 0
 WHEN (substr(r.id,1,1) GLOB '[0-7]') IS NOT TRUE THEN 0
 WHEN (r.id NOT GLOB '*[^0-9A-HJKMNP-TV-Z]*') IS NOT TRUE THEN 0
 WHEN (length(r.created_at)=24) IS NOT TRUE THEN 0
 WHEN (strftime('%Y-%m-%dT%H:%M:%fZ',r.created_at) IS r.created_at) IS NOT TRUE THEN 0
 WHEN (EXISTS(SELECT 1 FROM ledger_legacy_payment_facts p WHERE p.source_id=r.payment_id AND p.valid=1 AND p.currency=r.currency
 AND p.amount>=(SELECT SUM(rr.amount) FROM refunds rr WHERE rr.payment_id=r.payment_id))) IS NOT TRUE THEN 0
 WHEN (EXISTS(SELECT 1 FROM refund_approvals a WHERE a.id=r.approval_id AND a.payment_id=r.payment_id AND a.currency=r.currency AND a.amount=r.amount
 AND a.allocations_json=r.allocations_json AND a.idempotency_key_hash=r.idempotency_key_hash AND a.reason_code=r.reason_code AND a.requester_actor=r.created_by AND a.created_by<>r.created_by AND a.credit_lot_id IS r.credit_lot_id)) IS NOT TRUE THEN 0
 WHEN (json_type(r.allocations_json)='array') IS NOT TRUE THEN 0
 WHEN (json_array_length(r.allocations_json) BETWEEN 1 AND 50) IS NOT TRUE THEN 0
 WHEN (r.amount=(SELECT SUM(json_extract(j.value,'$.amount')) FROM json_each(r.allocations_json) j)) IS NOT TRUE THEN 0
 WHEN ((SELECT COUNT(DISTINCT CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END) FROM json_each(r.allocations_json) j)=json_array_length(r.allocations_json)) IS NOT TRUE THEN 0
 WHEN (NOT EXISTS(SELECT 1 FROM json_each(r.allocations_json) j WHERE json_type(j.value,'$.amount') IS NOT 'integer' OR json_extract(j.value,'$.amount')<=0
 OR NOT EXISTS(SELECT 1 FROM payment_allocations a WHERE a.id=CASE WHEN j.type='object' THEN json_extract(j.value,'$.allocation_id') END AND a.payment_id=r.payment_id AND a.currency=r.currency AND a.deleted_at IS NULL
 AND a.amount>=(SELECT SUM(json_extract(x.value,'$.amount')) FROM refunds rr,json_each(rr.allocations_json) x WHERE rr.payment_id=r.payment_id AND json_extract(x.value,'$.allocation_id')=a.id)))) IS NOT TRUE THEN 0
 WHEN ((r.credit_lot_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM payment_reversals x WHERE x.payment_id=r.payment_id))) IS NOT TRUE THEN 0
 WHEN ((r.credit_lot_id IS NULL OR EXISTS(SELECT 1 FROM credit_ledger l WHERE l.source_type='refund' AND l.source_id=r.id AND l.origin_id=r.credit_lot_id AND l.amount=-r.amount AND l.currency=r.currency))) IS NOT TRUE THEN 0
 ELSE 1 END AS valid
FROM refunds r;
