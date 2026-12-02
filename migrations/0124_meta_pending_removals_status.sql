-- تدقيق ChatGPT (أجزاء ٢٦-٤٥) H1: «استنفاد المحاولات» مش «اكتملت الإزالة». حالة صريحة للسجل:
-- pending (بيتستنزف) / retry_exhausted (فشل بعد ٣ محاولات، الهاشات محفوظة، مفيش تأكيد من ميتا، محتاج تدخل المالك) / confirmed_removed (ميتا أكّدت).
-- إضافي بس. الصفوف الموجودة: المقفولة بهاشات ممسوحة = confirmed_removed، والمقفولة وهاشاتها محفوظة (استنفاد قديم) = retry_exhausted وبتتفتح من جديد.
ALTER TABLE meta_pending_removals ADD COLUMN status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'retry_exhausted', 'confirmed_removed'));
UPDATE meta_pending_removals SET status = 'confirmed_removed' WHERE completed_at IS NOT NULL AND em_hash IS NULL AND ph_hash IS NULL AND NOT (attempts >= 3 AND last_error IS NOT NULL AND last_error <> 'deduped_by_0123');
UPDATE meta_pending_removals SET status = 'retry_exhausted' WHERE completed_at IS NOT NULL AND status = 'pending' AND last_error IS NOT NULL AND last_error <> 'deduped_by_0123';
-- reopen only the newest exhausted row per (audience, member), and only when no open row exists for that pair: the 0123 unique index never fails, older rows stay closed with their hashes kept as evidence.
UPDATE meta_pending_removals SET completed_at = NULL WHERE completed_at IS NOT NULL AND status = 'retry_exhausted'
  AND NOT EXISTS (SELECT 1 FROM meta_pending_removals o WHERE o.audience_id = meta_pending_removals.audience_id AND o.member_hash = meta_pending_removals.member_hash AND o.completed_at IS NULL)
  AND id = (SELECT x.id FROM meta_pending_removals x WHERE x.audience_id = meta_pending_removals.audience_id AND x.member_hash = meta_pending_removals.member_hash AND x.completed_at IS NOT NULL AND x.status = 'retry_exhausted' ORDER BY x.created_at DESC, x.id DESC LIMIT 1);
UPDATE meta_pending_removals SET status = 'confirmed_removed' WHERE completed_at IS NOT NULL AND status = 'pending';
