-- 0175_lessons_backfilled_at: حصص مولّدة بأثر رجعي (قرار أحمد 7 ديسمبر 2026).
-- العلامة صريحة عشان التقارير والواجهة تفرّق الحصة المرتجعة، والحصة دي بتتسجل status='scheduled'
-- (الحضور والمستحقات بتتحسب من status='held' بس) فمبتتحسبش حضور ولا مستحقات مدرس لحد ما حد يثبتها.
ALTER TABLE lessons ADD COLUMN backfilled_at TEXT;
