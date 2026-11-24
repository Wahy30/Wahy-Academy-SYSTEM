-- 0004_audit_redaction_strict: مراجعة PR #2 نقطة ٣ — تشديد trigger الـ redaction.
-- 0003 كان بيثبّت أعمدة الهوية بس؛ مع تصريح مفتوح كان ممكن يتكتب أي محتوى في before_json/after_json.
-- دلوقتي الـ UPDATE لازم يكون «مسح قيم» بس، لكل عمود من الاتنين:
--   - NULL يفضل NULL.
--   - JSON مش object (أو نص مش JSON) يفضل زي ما هو بالظبط.
--   - object: نفس المفاتيح top-level بالظبط (من غير إضافة ولا شيل)، وكل قيمة يا زي ما هي،
--     يا '[REDACTED]' لحقل من حقول التصريح المفتوح (audit_redactions.fields_json).
-- حدود الحماية دي (عن قصد): بتحمي من كود فيه bug أو استخدام غلط للطريق الرسمي، مش من حد معاه صلاحية DB كاملة
-- (يقدر يفتح تصريح بنفسه). ده كفاية — والـ D1 Time Travel بيفضل مرجع للتاريخ.
-- DELETE لسه ممنوع دايمًا (audit_log_no_delete من 0002 متغيرش).

DROP TRIGGER audit_log_no_update;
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
      OR (OLD.before_json IS NOT NULL AND NEW.before_json IS NOT NULL
          AND (NOT json_valid(OLD.before_json) OR json_type(OLD.before_json) <> 'object')
          AND NEW.before_json = OLD.before_json)
      OR (json_valid(OLD.before_json) AND json_type(OLD.before_json) = 'object'
          AND NEW.before_json IS NOT NULL AND json_valid(NEW.before_json) AND json_type(NEW.before_json) = 'object'
          AND (SELECT COUNT(*) FROM json_each(OLD.before_json)) = (SELECT COUNT(*) FROM json_each(NEW.before_json))
          AND NOT EXISTS (
            SELECT 1 FROM json_each(NEW.before_json) n
            LEFT JOIN json_each(OLD.before_json) o ON o.key = n.key
            WHERE o.key IS NULL
               OR NOT (
                 (n.type = o.type AND CASE WHEN n.type IN ('object', 'array') THEN json(n.value) = json(o.value)
                                           ELSE n.value IS o.value END)
                 OR (n.type = 'text' AND n.value = '[REDACTED]'
                     AND n.key IN (SELECT f.value FROM json_each(r.fields_json) f))
               )
          ))
    )
      AND (
      (OLD.after_json IS NULL AND NEW.after_json IS NULL)
      OR (OLD.after_json IS NOT NULL AND NEW.after_json IS NOT NULL
          AND (NOT json_valid(OLD.after_json) OR json_type(OLD.after_json) <> 'object')
          AND NEW.after_json = OLD.after_json)
      OR (json_valid(OLD.after_json) AND json_type(OLD.after_json) = 'object'
          AND NEW.after_json IS NOT NULL AND json_valid(NEW.after_json) AND json_type(NEW.after_json) = 'object'
          AND (SELECT COUNT(*) FROM json_each(OLD.after_json)) = (SELECT COUNT(*) FROM json_each(NEW.after_json))
          AND NOT EXISTS (
            SELECT 1 FROM json_each(NEW.after_json) n
            LEFT JOIN json_each(OLD.after_json) o ON o.key = n.key
            WHERE o.key IS NULL
               OR NOT (
                 (n.type = o.type AND CASE WHEN n.type IN ('object', 'array') THEN json(n.value) = json(o.value)
                                           ELSE n.value IS o.value END)
                 OR (n.type = 'text' AND n.value = '[REDACTED]'
                     AND n.key IN (SELECT f.value FROM json_each(r.fields_json) f))
               )
          ))
    )
  )
)
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
