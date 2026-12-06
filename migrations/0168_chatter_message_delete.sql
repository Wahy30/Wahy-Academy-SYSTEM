-- حذف تعليق أو ملاحظة من الشاتر (طلب أحمد 5 ديسمبر 2026): الكاتب يشيل اللي كتبه، والمالك/المدير يشيل أي تعليق.
-- الجدول append-only، فالحذف tombstone: العمودين دول بس اللي بيتغيروا، والتريجر بيمنع أي تعديل تاني على المحتوى.
ALTER TABLE entity_messages ADD COLUMN deleted_at TEXT;
ALTER TABLE entity_messages ADD COLUMN deleted_by TEXT;

DROP TRIGGER entity_messages_no_update;
CREATE TRIGGER entity_messages_no_update BEFORE UPDATE ON entity_messages
WHEN NEW.id IS NOT OLD.id
  OR NEW.entity_type IS NOT OLD.entity_type
  OR NEW.entity_id IS NOT OLD.entity_id
  OR NEW.kind IS NOT OLD.kind
  OR NEW.body IS NOT OLD.body
  OR NEW.meta_json IS NOT OLD.meta_json
  OR NEW.created_by IS NOT OLD.created_by
  OR NEW.created_at IS NOT OLD.created_at
BEGIN SELECT RAISE(ABORT, 'entity_messages is append-only'); END;

CREATE INDEX idx_entity_messages_live ON entity_messages(entity_type, entity_id, created_at, id) WHERE deleted_at IS NULL;
