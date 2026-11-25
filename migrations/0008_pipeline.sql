-- 0008_pipeline: مهمة ٤ — المراحل (وحدة pipeline). stage_history = مصدر الحقيقة للمرحلة وتقارير الفانل.
-- families.stage_key cache بيتحدث من الحدث family.stageChanged (وحدة families هي اللي بتكتبه).
-- مفيش بيانات حقيقية هنا.

CREATE TABLE stage_history (
  id                     TEXT PRIMARY KEY,
  family_id              TEXT NOT NULL REFERENCES families (id),
  from_stage_key         TEXT NOT NULL CHECK (from_stage_key IN ('new_conversation', 'qualified', 'trial_booked', 'trial_attended', 'offer_sent', 'subscribed_unpaid', 'paid', 'active', 'lost', 'disqualified')),
  to_stage_key           TEXT NOT NULL CHECK (to_stage_key IN ('new_conversation', 'qualified', 'trial_booked', 'trial_attended', 'offer_sent', 'subscribed_unpaid', 'paid', 'active', 'lost', 'disqualified')),
  reason_key             TEXT,                 -- إجباري مع lost/disqualified بس (المفاتيح في pipeline/keys.ts)
  at                     TEXT NOT NULL,
  by_user_id             TEXT REFERENCES users (id),   -- NULL لو الحركة من service token أو handler (actor بيقول مين)
  actor                  TEXT NOT NULL,        -- ActorRef: user:<id> · service:<id> · handler:<…>
  note                   TEXT,                 -- نص حر (بيتمسح في إخفاء الهوية)
  -- سلسلة الانتقالات: كل سطر بيشاور على السطر اللي قبله (NULL = أول انتقال للكارت).
  -- الـ UNIQUE تحت بيمنع حركتين من نفس الحالة في نفس الوقت (optimistic check على مستوى الـ DB ← 409).
  prev_id                TEXT REFERENCES stage_history (id),
  -- سطور اتنقلت من كارت اتدمج (family.merged): بتفضل للتقارير، ومبتدخلش في حساب المرحلة الحالية.
  merged_from_family_id  TEXT REFERENCES families (id),
  created_at             TEXT NOT NULL,
  created_by             TEXT,
  updated_at             TEXT NOT NULL,
  deleted_at             TEXT,
  CHECK (from_stage_key <> to_stage_key),
  CHECK ((to_stage_key IN ('lost', 'disqualified') AND reason_key IS NOT NULL AND length(trim(reason_key)) > 0)
      OR (to_stage_key NOT IN ('lost', 'disqualified') AND reason_key IS NULL))
);
CREATE INDEX idx_stage_history_family ON stage_history (family_id, at);
CREATE INDEX idx_stage_history_at ON stage_history (at);
CREATE INDEX idx_stage_history_to_stage ON stage_history (to_stage_key, at);
CREATE INDEX idx_stage_history_by_user ON stage_history (by_user_id);
CREATE INDEX idx_stage_history_prev ON stage_history (prev_id);
CREATE INDEX idx_stage_history_merged_from ON stage_history (merged_from_family_id);
-- سطر واحد بس ممكن يكمّل بعد أي سطر (أو يبدأ السلسلة) لنفس الكارت.
CREATE UNIQUE INDEX uq_stage_history_chain ON stage_history (family_id, COALESCE(prev_id, ''))
  WHERE merged_from_family_id IS NULL AND deleted_at IS NULL;

-- append-only: الانتقال اتسجل خلاص. المسموح بس: نقل الكارت في الدمج (للكارت اللي اتدمج فيه)، ومسح الملاحظة في إخفاء الهوية.
CREATE TRIGGER stage_history_no_delete BEFORE DELETE ON stage_history
BEGIN SELECT RAISE(ABORT, 'stage_history is append-only'); END;
CREATE TRIGGER stage_history_no_rewrite BEFORE UPDATE ON stage_history
WHEN NOT (
  NEW.id = OLD.id AND NEW.from_stage_key = OLD.from_stage_key AND NEW.to_stage_key = OLD.to_stage_key
  AND NEW.reason_key IS OLD.reason_key AND NEW.at = OLD.at AND NEW.by_user_id IS OLD.by_user_id
  AND NEW.actor = OLD.actor AND NEW.prev_id IS OLD.prev_id AND NEW.created_at = OLD.created_at
  AND NEW.created_by IS OLD.created_by AND NEW.deleted_at IS OLD.deleted_at
  AND (NEW.note IS OLD.note OR NEW.note IS NULL)
  AND (
    (NEW.family_id = OLD.family_id AND NEW.merged_from_family_id IS OLD.merged_from_family_id)
    -- نقل الدمج: بس للكارت اللي اتدمج فيه فعلًا، والمصدر الأصلي بيفضل (حتى في الدمج المتسلسل X ← S ← T).
    OR (NEW.merged_from_family_id = COALESCE(OLD.merged_from_family_id, OLD.family_id)
        AND EXISTS (SELECT 1 FROM families WHERE id = OLD.family_id AND merged_into_id = NEW.family_id))
  )
)
BEGIN SELECT RAISE(ABORT, 'stage_history is append-only'); END;
