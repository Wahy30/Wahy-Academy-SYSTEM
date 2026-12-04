-- أداء (٤ ديسمبر): ترتيب القوايم بمفتاح ثابت (starts_at, id) و(created_at, id) كان بيحتاج TEMP B-TREE
-- لأن الفهرس القديم على العمود الأول بس. الفهارس دي بتغطي الترتيب كامل، فالفهرس الواحد على starts_at بقى مكرر.
CREATE INDEX IF NOT EXISTS idx_lessons_starts_at_id ON lessons (starts_at, id);
CREATE INDEX IF NOT EXISTS idx_families_created_at_id ON families (created_at, id);
DROP INDEX IF EXISTS idx_lessons_starts_at;
