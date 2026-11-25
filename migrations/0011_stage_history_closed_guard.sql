-- 0011_stage_history_closed_guard: مراجعة الأمان (PR #2–#5) نقطة ٣.
-- ١) مفيش انتقال جديد على كارت ممسوح/مدموج أو متخفي (سباق مع الدمج أو الإخفاء ← الـ batch كله يترفض).
CREATE TRIGGER stage_history_family_closed BEFORE INSERT ON stage_history
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
-- ٢) سطور بملاحظة متتنقلش لكارت متخفي (حدث دمج متأخر بعد الإخفاء) — الملاحظة لازم تتمسح وهي بتتنقل.
CREATE TRIGGER stage_history_note_anonymized BEFORE UPDATE ON stage_history
WHEN NEW.note IS NOT NULL AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;
