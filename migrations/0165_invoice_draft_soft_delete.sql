-- بند 7 (أودو 19 «Delete»): حذف مسودة = إخفاء من القايمة مع الاحتفاظ بالأثر، مش حذف صفوف.
-- سبب التصميم: جداول المسودة عليها حراس append-only (billing_draft_no_delete / billing_draft_lines_no_delete /
-- billing_draft_history_no_delete) — حذف فعلي كان هيكسر السلسلة ويخالف قاعدة السجل. الحل: deleted_at على المسودة،
-- وكل القراءات والقوايم بتستثنيه، وصف تدقيق في audit_log بيسجل مين حذف وإمتى ومحتوى المسودة المختصر.
ALTER TABLE invoice_drafts ADD COLUMN deleted_at TEXT;

-- حارس واحد على مستوى الداتابيز: مسودة اتأكدت قبل كده (أو اتأكدت في أي وقت) مايصحش تتحذف،
-- ومينفعش تحذف مسودة محذوفة تاني.
CREATE TRIGGER billing_draft_soft_delete_guard BEFORE UPDATE OF deleted_at ON invoice_drafts
WHEN NEW.deleted_at IS NOT NULL AND (
  OLD.deleted_at IS NOT NULL
  OR EXISTS(SELECT 1 FROM invoice_draft_history h WHERE h.draft_id=NEW.id AND h.status='confirmed')
)
BEGIN SELECT RAISE(ABORT,'billing_draft_conflict'); END;
