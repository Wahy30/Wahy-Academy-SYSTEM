-- دوت (رِلي المنسق 5:42:45 م): سبب الرجوع لمسودة مدفون في JSON سجل التغييرات ومش قابل للقراءة/العرض. موافقة المالك (رِلي المنسق 5:47 م) بشرطين: (1) إضافي بالكامل — عمود جديد nullable من غير أي تغيير على الصفوف الموجودة، مع تعبئة الصفوف القديمة اللي سببها موجود في الـJSON في نفس الميجريشن؛ (2) العمود لازم يتقرأ ويتعرض في سجل التغييرات وشاشة التصحيحات.
-- مراجعة دوت للميجريشن (رِلي المنسق 6:35:32 م، قبل التطبيق): الاختيار حسب entity/action من جرد round72 مش ترتيب عام؛ نص JSON غير فارغ بس و«[REDACTED]» مرفوضة صراحة؛ النصوص الحرة اللي ممكن تكون شخصية (stop_note/pause_note/reversal_reason/reason_requested/backfill_reason) مش بتتنسخ — المفتاح المرمّز بس، والاستثناء reason_text بتاع الرجوع لمسودة لأنه مكتوب للعرض. المصدر الموحد للمفاتيح: src/worker/audit-reason.ts (نفس الترتيب).
-- التعبئة idempotent: WHERE reason IS NULL — إعادة تشغيلها ما تمسحش قيمة اتكتبت صراحة بعد كده. (ALTER ADD COLUMN ليه IF NOT EXISTS في SQLite — لكن D1 مش بيعيد الميجريشن المتطبقة أصلًا، ولو اتنفذت يدويًا تاني هتفشل بأمان في أول سطر قبل ما تلمس حاجة.)
ALTER TABLE audit_log ADD COLUMN reason TEXT;
-- التعبئة بتلمس صفوف موجودة، وحارس 0007 بيرفض أي UPDATE برّا تصريح الإخفاء — فبنوقفه جوه نفس الميجريشن الذرّية ونرجّعه بنصه الحرفي بعد التعبئة.
DROP TRIGGER IF EXISTS audit_log_no_update;
UPDATE audit_log SET reason=CASE
  WHEN entity='invoices' AND action='void' THEN COALESCE(CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_text')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_text')),''),'[REDACTED]') END, CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END)
  WHEN entity='invoices' AND action='return_to_draft' THEN COALESCE(CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_text')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_text')),''),'[REDACTED]') END, CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END)
  WHEN entity='payment_requests' AND action='reject' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='payment_reversals' AND action='create' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='refunds' AND action='create' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='refund_approvals' AND action='create' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='refund_approval_cancellations' AND action='create' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason')),''),'[REDACTED]') END
  WHEN entity='refund_cancellations' AND action='create' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason')),''),'[REDACTED]') END
  WHEN entity='refund_posting_deferrals' AND action='create' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='subscriptions' AND action='change_close' THEN COALESCE(CASE WHEN json_valid(after_json) AND json_type(after_json,'$.stop_reason_key')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.stop_reason_key')),''),'[REDACTED]') END, CASE WHEN json_valid(before_json) AND json_type(before_json,'$.stop_reason_key')='text' THEN NULLIF(NULLIF(TRIM(json_extract(before_json,'$.stop_reason_key')),''),'[REDACTED]') END)
  WHEN entity='subscriptions' AND action='stop' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.stop_reason_key')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.stop_reason_key')),''),'[REDACTED]') END
  WHEN entity='subscriptions' AND action='create' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.capacity_override_reason_key')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.capacity_override_reason_key')),''),'[REDACTED]') END
  WHEN entity='period_lock_actions' AND action='reopen' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason')),''),'[REDACTED]') END
  WHEN entity='ledger_backfill' AND action='create' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason')),''),'[REDACTED]') END
  WHEN entity='ad_spend_entries' AND action='base' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='ad_spend_entries' AND action='adjustment' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='ad_spend_postings' AND action='post' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='ad_spend_postings' AND action='defer' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='expense_history' AND action='draft' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='expense_history' AND action='cancelled' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='expense_history' AND action='confirmed' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='expense_history' AND action='voided' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='payroll_history' AND action='draft' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='payroll_history' AND action='cancelled' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='payroll_history' AND action='confirmed' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='payroll_history' AND action='voided' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='staff_payroll_history' AND action='draft' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='staff_payroll_history' AND action='cancelled' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END
  WHEN entity='stage_history' AND action='create' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_key')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_key')),''),'[REDACTED]') END
  WHEN entity='families' AND action='stage_cache' THEN COALESCE(CASE WHEN json_valid(after_json) AND json_type(after_json,'$.lost_reason_key')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.lost_reason_key')),''),'[REDACTED]') END, CASE WHEN json_valid(after_json) AND json_type(after_json,'$.disqualify_reason_key')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.disqualify_reason_key')),''),'[REDACTED]') END)
  WHEN entity='lesson_conflicts' AND action='reopen' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_key')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_key')),''),'[REDACTED]') END
  WHEN entity='lesson_conflicts' AND action='create' THEN CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_key')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_key')),''),'[REDACTED]') END
  WHEN entity='notification_queue' AND action='cancelled' THEN COALESCE(CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END, CASE WHEN json_valid(after_json) AND json_type(after_json,'$.failure_reason')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.failure_reason')),''),'[REDACTED]') END, CASE WHEN json_valid(after_json) AND json_type(after_json,'$.skip_reason')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.skip_reason')),''),'[REDACTED]') END)
  WHEN entity='notification_queue' AND action='dead_letter' THEN COALESCE(CASE WHEN json_valid(after_json) AND json_type(after_json,'$.reason_code')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.reason_code')),''),'[REDACTED]') END, CASE WHEN json_valid(after_json) AND json_type(after_json,'$.failure_reason')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.failure_reason')),''),'[REDACTED]') END, CASE WHEN json_valid(after_json) AND json_type(after_json,'$.skip_reason')='text' THEN NULLIF(NULLIF(TRIM(json_extract(after_json,'$.skip_reason')),''),'[REDACTED]') END)
  ELSE NULL END
WHERE reason IS NULL;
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
