-- تدقيق ٣٣ (c): عملية إزالة مفتوحة واحدة لكل (جمهور، عضو). قبل الفهرس: أقدم صف مفتوح بيفضل والمكررات بتتقفل (مش بتتمسح)
-- وهاشاتها بتتمسح — نفس الدليل محفوظ في الصف الأقدم. إضافي بس؛ بيتطبق على staging/production بـ GO صريح بعد 0118-0122.
UPDATE meta_pending_removals SET completed_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), em_hash = NULL, ph_hash = NULL, last_error = 'deduped_by_0123'
WHERE completed_at IS NULL AND id <> (
  SELECT p2.id FROM meta_pending_removals p2
  WHERE p2.audience_id = meta_pending_removals.audience_id AND p2.member_hash = meta_pending_removals.member_hash AND p2.completed_at IS NULL
  ORDER BY p2.created_at, p2.id LIMIT 1);
CREATE UNIQUE INDEX idx_meta_pending_removals_open_unique ON meta_pending_removals (audience_id, member_hash) WHERE completed_at IS NULL;
