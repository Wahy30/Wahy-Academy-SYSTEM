-- تدقيق ٣٣ (c): عملية إزالة مفتوحة واحدة لكل (جمهور، عضو) — تكرار الإدراج بيتجاهل بدل ما يعمل صفوف زيادة.
-- إضافي بس؛ بيتطبق على staging/production بـ GO صريح بعد 0118-0122.
CREATE UNIQUE INDEX idx_meta_pending_removals_open_unique ON meta_pending_removals (audience_id, member_hash) WHERE completed_at IS NULL;
