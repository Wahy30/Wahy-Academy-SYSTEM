-- تعبئة رجعية (قرار الأربعة ٣:٤٤ م): كل أسرة موجودة بتاخد حدث واحد بمصدر «استيراد» على مرحلتها الحالية،
-- بتاريخ إنشائها (يوم القاهرة). المفتاح الخارجي 'family:<id>' بيمنع التكرار لو الترحيل اتعاد.
-- الأسرة المخفية أو المدمجة أو الممسوحة مبتاخدش حدث.
INSERT OR IGNORE INTO family_stage_events (id, family_id, stage_key, event_date, source, external_id, created_by, created_at)
SELECT upper(substr(hex(randomblob(16)), 1, 26)), f.id, f.stage_key, substr(f.created_at, 1, 10), 'import', 'family:' || f.id, NULL, f.created_at
FROM families f
WHERE f.deleted_at IS NULL
  AND f.anonymized_at IS NULL
  AND f.merged_into_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM family_stage_events e WHERE e.family_id = f.id);
