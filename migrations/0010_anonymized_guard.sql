-- 0010_anonymized_guard: مراجعة الأمان (PR #2–#5) نقطة ١ — بعد إخفاء الهوية مفيش بيانات شخصية ترجع للكارت.
-- الحماية جوه الـ DB (نفس الـ batch)، فبتغطي أي سباق وأي وحدة جاية. المسموح على كارت مخفي:
-- قيم الإخفاء نفسها (NULL / '[REDACTED]') — يعني الإخفاء وإعادته شغالين — وأي عمود مش شخصي (cache المرحلة، opt-out…).

-- families: الحقول الشخصية لازم تفضل ممسوحة، والكارت ميرجعش «مش مخفي».
CREATE TRIGGER families_anonymized_guard BEFORE UPDATE ON families
WHEN OLD.anonymized_at IS NOT NULL AND (
  NEW.anonymized_at IS NULL OR NEW.parent_name IS NOT NULL OR NEW.email IS NOT NULL OR NEW.state_city IS NOT NULL
  OR NEW.notes IS NOT NULL OR NEW.next_step <> '[REDACTED]' OR NEW.priority_suggested_reason IS NOT NULL
)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

-- الجداول التابعة: مفيش سطر جديد على كارت مخفي، والتعديل بقيم الإخفاء بس.
CREATE TRIGGER family_contacts_anonymized_insert BEFORE INSERT ON family_contacts
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;
CREATE TRIGGER family_contacts_anonymized_update BEFORE UPDATE ON family_contacts
WHEN NEW.phone_e164 IS NOT NULL AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

CREATE TRIGGER children_anonymized_insert BEFORE INSERT ON children
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;
CREATE TRIGGER children_anonymized_update BEFORE UPDATE ON children
WHEN (NEW.name <> '[REDACTED]' OR NEW.notes IS NOT NULL)
  AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

CREATE TRIGGER qualification_answers_anonymized_insert BEFORE INSERT ON qualification_answers
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;
CREATE TRIGGER qualification_answers_anonymized_update BEFORE UPDATE ON qualification_answers
WHEN NEW.answer <> '[REDACTED]' AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

CREATE TRIGGER family_objections_anonymized_insert BEFORE INSERT ON family_objections
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;
CREATE TRIGGER family_objections_anonymized_update BEFORE UPDATE ON family_objections
WHEN NEW.note IS NOT NULL AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;

CREATE TRIGGER ads_attribution_anonymized_insert BEFORE INSERT ON ads_attribution
WHEN NEW.ctwa_clid IS NOT NULL AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;
CREATE TRIGGER ads_attribution_anonymized_update BEFORE UPDATE ON ads_attribution
WHEN NEW.ctwa_clid IS NOT NULL AND EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND anonymized_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_anonymized'); END;
