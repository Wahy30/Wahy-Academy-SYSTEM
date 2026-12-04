-- 0153: أداء — قايمة الحصص بفلتر الحالة كانت بتعمل TEMP B-TREE لترتيب id بعد starts_at.
-- فهرس (status, starts_at, id) بيخلي الترتيب من الفهرس نفسه (الخطة قبل: SEARCH + USE TEMP B-TREE FOR LAST TERM OF ORDER BY).
CREATE INDEX idx_lessons_status_starts_id ON lessons (status, starts_at, id);
