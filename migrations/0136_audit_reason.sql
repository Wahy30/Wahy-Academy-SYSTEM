-- دوت (رِلي المنسق 5:42:45 م): سبب الرجوع لمسودة مدفون في JSON سجل التغييرات ومش قابل للقراءة/العرض. موافقة المالك (رِلي المنسق 5:47 م) بشرطين: (1) إضافي بالكامل — عمود جديد nullable من غير أي تغيير على الصفوف الموجودة، مع تعبئة الصفوف القديمة اللي سببها موجود في الـJSON في نفس الميجريشن؛ (2) العمود لازم يتقرأ ويتعرض في سجل التغييرات وشاشة التصحيحات.
-- التعبئة بتسحب السبب الحر أولًا (reason_text ثم reversal_reason ثم reason) وبعدين المفاتيح المرمّزة، من after_json ثم before_json، وتسيب الصف NULL لو مفيش سبب مسجل — مفيش أي قيمة مخترعة.
ALTER TABLE audit_log ADD COLUMN reason TEXT;
-- التعبئة بتلمس صفوف موجودة، وحارس 0007 بيرفض أي UPDATE برّا تصريح الإخفاء — فبنوقفه جوه نفس الميجريشن الذرّية ونرجّعه بنصه الحرفي بعد التعبئة.
DROP TRIGGER audit_log_no_update;
UPDATE audit_log SET reason=COALESCE(
  json_extract(after_json,'$.reason_text'),
  json_extract(after_json,'$.reversal_reason'),
  json_extract(after_json,'$.reason'),
  json_extract(before_json,'$.reason'),
  json_extract(after_json,'$.backfill_reason'),
  json_extract(after_json,'$.reason_requested'),
  json_extract(after_json,'$.reason_code'),
  json_extract(before_json,'$.reason_code'),
  json_extract(after_json,'$.stop_reason_key'),
  json_extract(before_json,'$.stop_reason_key'),
  json_extract(after_json,'$.reason_key'),
  json_extract(after_json,'$.lost_reason_key'),
  json_extract(after_json,'$.disqualify_reason_key'),
  json_extract(after_json,'$.capacity_override_reason_key')
);
-- إعادة بناء الحارس بنفس نص 0007 بالظبط بعد التعبئة.
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
WHEN NOT (
  NEW.redaction_id IS NOT NULL
  AND NEW.redaction_id IS NOT OLD.redaction_id
  AND NEW.id = OLD.id AND NEW.user_id IS OLD.user_id AND NEW.actor = OLD.actor
  AND NEW.entity = OLD.entity AND NEW.entity_id = OLD.entity_id AND NEW.action = OLD.action
  AND NEW.request_id IS OLD.request_id AND NEW.at = OLD.at
  AND EXISTS (
    SELECT 1 FROM audit_redactions r
    WHERE r.id = NEW.redaction_id AND r.status = 'open'
      AND EXISTS (SELECT 1 FROM json_each(r.targets_json) t WHERE t.value = OLD.entity || ':' || OLD.entity_id)
      AND (
      (OLD.before_json IS NULL AND NEW.before_json IS NULL)
      OR (OLD.before_json IS NOT NULL AND NEW.before_json IS NOT NULL AND NEW.before_json = OLD.before_json)
      OR (json_valid(OLD.before_json) AND json_type(OLD.before_json) IN ('object', 'array')
          AND NEW.before_json IS NOT NULL AND json_valid(NEW.before_json) AND json_type(NEW.before_json) = json_type(OLD.before_json)
          AND (SELECT COUNT(*) FROM json_tree(OLD.before_json)) = (SELECT COUNT(*) FROM json_tree(NEW.before_json))
          AND NOT EXISTS (
            SELECT 1 FROM json_tree(NEW.before_json) n
            LEFT JOIN json_tree(OLD.before_json) o ON o.fullkey = n.fullkey
            WHERE o.fullkey IS NULL
               OR NOT (
                 (n.type IN ('object', 'array') AND o.type = n.type)
                 OR (n.type NOT IN ('object', 'array') AND n.type = o.type AND n.atom IS o.atom)
                 OR (n.type = 'text' AND n.atom = '[REDACTED]' AND o.type NOT IN ('object', 'array', 'null')
                     AND EXISTS (SELECT 1 FROM json_each(r.fields_json) f
                                 WHERE instr(n.fullkey || '.', '.' || f.value || '.') > 0
                                    OR instr(n.fullkey || '[', '.' || f.value || '[') > 0
                                    OR instr(n.fullkey || '.', '."' || f.value || '".') > 0
                                    OR instr(n.fullkey || '[', '."' || f.value || '"[') > 0))
               )
          ))
    )
      AND (
      (OLD.after_json IS NULL AND NEW.after_json IS NULL)
      OR (OLD.after_json IS NOT NULL AND NEW.after_json IS NOT NULL AND NEW.after_json = OLD.after_json)
      OR (json_valid(OLD.after_json) AND json_type(OLD.after_json) IN ('object', 'array')
          AND NEW.after_json IS NOT NULL AND json_valid(NEW.after_json) AND json_type(NEW.after_json) = json_type(OLD.after_json)
          AND (SELECT COUNT(*) FROM json_tree(OLD.after_json)) = (SELECT COUNT(*) FROM json_tree(NEW.after_json))
          AND NOT EXISTS (
            SELECT 1 FROM json_tree(NEW.after_json) n
            LEFT JOIN json_tree(OLD.after_json) o ON o.fullkey = n.fullkey
            WHERE o.fullkey IS NULL
               OR NOT (
                 (n.type IN ('object', 'array') AND o.type = n.type)
                 OR (n.type NOT IN ('object', 'array') AND n.type = o.type AND n.atom IS o.atom)
                 OR (n.type = 'text' AND n.atom = '[REDACTED]' AND o.type NOT IN ('object', 'array', 'null')
                     AND EXISTS (SELECT 1 FROM json_each(r.fields_json) f
                                 WHERE instr(n.fullkey || '.', '.' || f.value || '.') > 0
                                    OR instr(n.fullkey || '[', '.' || f.value || '[') > 0
                                    OR instr(n.fullkey || '.', '."' || f.value || '".') > 0
                                    OR instr(n.fullkey || '[', '."' || f.value || '"[') > 0))
               )
          ))
    )
  )
)
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
