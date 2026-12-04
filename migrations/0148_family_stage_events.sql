-- أحداث مراحل الأسرة (قرار ٤ ديسمبر): جدول append-only — كل مرحلة بتتسجل حدث بسطر بتاريخه ومصدره،
-- وهو المصدر الوحيد لعدّ وقايمة كل رقم فنل (نفس الاستعلام للاتنين، نفس الفترة والفلاتر والصلاحيات).
-- المصدر: event = حدث حقيقي (حجز/حضور/دفع)، direct = محادثة مباشرة، import = استيراد قديم.
-- external_id بيمنع تكرار نفس الحدث من نفس المصدر (مفتاح فريد جزئي).
CREATE TABLE IF NOT EXISTS family_stage_events (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL,
  stage_key TEXT NOT NULL,
  event_date TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('event', 'direct', 'import')),
  external_id TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_family_stage_events_dedupe
  ON family_stage_events (source, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_family_stage_events_stage_date
  ON family_stage_events (stage_key, event_date, family_id);
CREATE INDEX IF NOT EXISTS idx_family_stage_events_family
  ON family_stage_events (family_id, event_date);
-- append-only: مفيش تعديل ولا حذف بعد الكتابة
CREATE TRIGGER IF NOT EXISTS family_stage_events_no_update BEFORE UPDATE ON family_stage_events
BEGIN SELECT RAISE(ABORT, 'family_stage_events is append-only'); END;
CREATE TRIGGER IF NOT EXISTS family_stage_events_no_delete BEFORE DELETE ON family_stage_events
BEGIN SELECT RAISE(ABORT, 'family_stage_events is append-only'); END;
