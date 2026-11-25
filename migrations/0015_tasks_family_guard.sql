-- 0015_tasks_family_guard: مراجعة ChatGPT M-05 (بدل TODO(task 11)) — نفس نمط 0011/0012/0014 على tasks.
-- مهمة جديدة على كارت ممسوح/مدموج (deleted_at) أو متخفي ← مرفوضة (handler متأخر مبيعملش شغل على كارت مقفول).
-- مهام النظام والمدرس (family_id NULL) مش متأثرة.
CREATE TRIGGER tasks_family_closed BEFORE INSERT ON tasks
WHEN NEW.family_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND (deleted_at IS NOT NULL OR anonymized_at IS NOT NULL))
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;

-- كارت متخفي: عنوان المهمة (نص حر) لازم يفضل ممسوح — قيمة الإخفاء بس ('[REDACTED]').
CREATE TRIGGER tasks_anonymized_update BEFORE UPDATE ON tasks
WHEN NEW.family_id IS NOT NULL AND NEW.title <> '[REDACTED]'
  AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;
