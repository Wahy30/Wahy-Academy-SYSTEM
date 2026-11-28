-- OD-07: reject overlapping live scheduled lessons for the same teacher, using half-open UTC intervals.
-- decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
CREATE TRIGGER IF NOT EXISTS lessons_teacher_overlap_insert BEFORE INSERT ON lessons
WHEN NEW.status = 'scheduled' AND NEW.deleted_at IS NULL AND EXISTS (
  SELECT 1 FROM lessons l
  WHERE l.teacher_id = NEW.teacher_id AND l.status = 'scheduled' AND l.deleted_at IS NULL
    AND l.starts_at < strftime('%Y-%m-%dT%H:%M:%fZ', NEW.starts_at, '+' || NEW.duration_min || ' minutes')
    AND strftime('%Y-%m-%dT%H:%M:%fZ', l.starts_at, '+' || l.duration_min || ' minutes') > NEW.starts_at
)
BEGIN SELECT RAISE(ABORT, 'teacher busy: overlapping lesson'); END;

-- decided by Ahmed's delegation (1:13 AM) with ChatGPT/engineer agreement; owners have NOT seen it
-- Include deleted_at so restoring a soft-deleted lesson cannot bypass the same rule.
-- proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
CREATE TRIGGER IF NOT EXISTS lessons_teacher_overlap_update BEFORE UPDATE OF starts_at, duration_min, teacher_id, status, deleted_at ON lessons
WHEN NEW.status = 'scheduled' AND NEW.deleted_at IS NULL AND EXISTS (
  SELECT 1 FROM lessons l
  WHERE l.id <> OLD.id AND l.teacher_id = NEW.teacher_id AND l.status = 'scheduled' AND l.deleted_at IS NULL
    AND l.starts_at < strftime('%Y-%m-%dT%H:%M:%fZ', NEW.starts_at, '+' || NEW.duration_min || ' minutes')
    AND strftime('%Y-%m-%dT%H:%M:%fZ', l.starts_at, '+' || l.duration_min || ' minutes') > NEW.starts_at
)
BEGIN SELECT RAISE(ABORT, 'teacher busy: overlapping lesson'); END;
