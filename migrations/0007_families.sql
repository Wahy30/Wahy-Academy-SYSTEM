-- 0007_families: مهمة ٣ — كارت العميل (وحدة families) + tx_guards (optimistic check) + trigger الإخفاء المتداخل.
-- قواعد CLAUDE.md §٦: id ulid · created_at · created_by · updated_at · deleted_at · index على كل FK وعمود تاريخ بيتفلتر.
-- مفيش بيانات حقيقية هنا. الـ seed (لو اتعمل) أرقام وأسماء وهمية بس.

-- ===== tx_guards — tx.expect(): INSERT NULL هنا ← الـ batch كله يترفض (D1 مفيهاش transactions تفاعلية).
-- الجدول دايمًا فاضي؛ عمره ما بيتكتب فيه صف.
CREATE TABLE tx_guards (ok INTEGER NOT NULL);
CREATE TRIGGER tx_guards_never_stores BEFORE INSERT ON tx_guards
WHEN NEW.ok IS NOT NULL
BEGIN SELECT RAISE(ABORT, 'tx_guards stores nothing'); END;

-- ===== families — الكارت. مفيش كارت من غير مصدر + خطوة جاية بتاريخها + مسؤول (CHECK + الـ service).
CREATE TABLE families (
  id                         TEXT PRIMARY KEY,
  parent_name                TEXT,                            -- ممكن يكون مش معروف أول محادثة
  email                      TEXT,
  country                    TEXT,                            -- ISO-3166 alpha-2 (افتراضي من كود الرقم)
  state_city                 TEXT,
  timezone                   TEXT,                            -- IANA؛ NULL = محتاج الموظف يحددها
  timezone_source            TEXT NOT NULL DEFAULT 'auto' CHECK (timezone_source IN ('auto', 'manual')),
  language                   TEXT,
  source_key                 TEXT NOT NULL CHECK (length(trim(source_key)) > 0),
  stage_key                  TEXT NOT NULL DEFAULT 'new_conversation',   -- cache؛ مصدر الحقيقة stage_history (مهمة ٤)
  stage_cached_at            TEXT,
  priority                   TEXT CHECK (priority IN ('hot', 'warm', 'cold')),
  priority_suggested         TEXT CHECK (priority_suggested IN ('hot', 'warm', 'cold')),   -- مرحلة ٢
  priority_suggested_reason  TEXT,
  priority_suggested_at      TEXT,
  next_step                  TEXT NOT NULL CHECK (length(trim(next_step)) > 0),
  next_step_at               TEXT NOT NULL,
  assignee_id                TEXT NOT NULL REFERENCES users (id),
  lost_reason_key            TEXT,
  disqualify_reason_key      TEXT,
  out_of_market              INTEGER NOT NULL DEFAULT 0 CHECK (out_of_market IN (0, 1)),
  contact_opt_out            INTEGER NOT NULL DEFAULT 0 CHECK (contact_opt_out IN (0, 1)),
  contact_opt_out_at         TEXT,
  notes                      TEXT,
  merged_into_id             TEXT REFERENCES families (id),   -- الكارت اتدمج في كارت تاني (deleted_at بيتحط معاه)
  anonymized_at              TEXT,                            -- طلب مسح بيانات اتنفذ
  created_at                 TEXT NOT NULL,
  created_by                 TEXT,
  updated_at                 TEXT NOT NULL,
  deleted_at                 TEXT,
  CHECK (merged_into_id IS NULL OR (deleted_at IS NOT NULL AND merged_into_id <> id))
);
CREATE INDEX idx_families_assignee ON families (assignee_id);
CREATE INDEX idx_families_merged_into ON families (merged_into_id);
CREATE INDEX idx_families_next_step_at ON families (next_step_at);
CREATE INDEX idx_families_stage ON families (stage_key);
CREATE INDEX idx_families_created_at ON families (created_at);

-- ===== family_contacts — الرقم UNIQUE هنا (منع التكرار). تغيير الرقم = سطر جديد.
-- phone_e164 بيبقى NULL بس لو السطر اتشال (deleted_at) — فالرقم يرجع متاح.
CREATE TABLE family_contacts (
  id            TEXT PRIMARY KEY,
  family_id     TEXT NOT NULL REFERENCES families (id),
  phone_e164    TEXT UNIQUE CHECK (phone_e164 IS NULL OR (phone_e164 GLOB '+[1-9]*' AND length(phone_e164) BETWEEN 8 AND 16)),
  relation      TEXT NOT NULL CHECK (relation IN ('father', 'mother', 'guardian', 'other')),
  is_primary    INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  has_whatsapp  INTEGER CHECK (has_whatsapp IN (0, 1)),       -- NULL = مش معروف
  created_at    TEXT NOT NULL,
  created_by    TEXT,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT,
  CHECK (phone_e164 IS NOT NULL OR deleted_at IS NOT NULL)
);
CREATE INDEX idx_family_contacts_family ON family_contacts (family_id);
CREATE UNIQUE INDEX uq_family_contacts_primary ON family_contacts (family_id) WHERE is_primary = 1 AND deleted_at IS NULL;

-- ===== children
CREATE TABLE children (
  id                   TEXT PRIMARY KEY,
  family_id            TEXT NOT NULL REFERENCES families (id),
  name                 TEXT NOT NULL,
  birth_year           INTEGER CHECK (birth_year IS NULL OR birth_year BETWEEN 1990 AND 2100),
  age_at               INTEGER CHECK (age_at IS NULL OR age_at BETWEEN 0 AND 30),
  age_recorded_at      TEXT,
  level_key            TEXT,
  goal_key             TEXT,
  teacher_gender_pref  TEXT CHECK (teacher_gender_pref IN ('male', 'female', 'any')),
  notes                TEXT,
  created_at           TEXT NOT NULL,
  created_by           TEXT,
  updated_at           TEXT NOT NULL,
  deleted_at           TEXT,
  CHECK (age_at IS NULL OR age_recorded_at IS NOT NULL)
);
CREATE INDEX idx_children_family ON children (family_id);

-- ===== qualification_answers — إجابة واحدة سارية لكل سؤال
CREATE TABLE qualification_answers (
  id            TEXT PRIMARY KEY,
  family_id     TEXT NOT NULL REFERENCES families (id),
  question_key  TEXT NOT NULL,
  answer        TEXT NOT NULL,
  answered_at   TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  created_by    TEXT,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE UNIQUE INDEX uq_qualification_answers ON qualification_answers (family_id, question_key) WHERE deleted_at IS NULL;
CREATE INDEX idx_qualification_answers_answered_at ON qualification_answers (answered_at);

-- ===== family_objections
CREATE TABLE family_objections (
  id             TEXT PRIMARY KEY,
  family_id      TEXT NOT NULL REFERENCES families (id),
  objection_key  TEXT NOT NULL,
  note           TEXT,
  at             TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  created_by     TEXT,
  updated_at     TEXT NOT NULL,
  deleted_at     TEXT
);
CREATE INDEX idx_family_objections_family ON family_objections (family_id);
CREATE INDEX idx_family_objections_at ON family_objections (at);

-- ===== preapproved_map — «خريطة الرسائل الجاهزة» (الإسناد اليدوي قبل الربط التلقائي)
CREATE TABLE preapproved_map (
  id            TEXT PRIMARY KEY,
  message_text  TEXT NOT NULL,              -- نص رسالة الإعلان الجاهزة (مش بيانات عميل)
  campaign_id   TEXT,
  ad_id         TEXT,
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at    TEXT NOT NULL,
  created_by    TEXT,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX idx_preapproved_map_ad ON preapproved_map (ad_id);

-- ===== ads_attribution — التقارير بأول لمسة (first touch)
CREATE TABLE ads_attribution (
  id              TEXT PRIMARY KEY,
  family_id       TEXT NOT NULL REFERENCES families (id),
  preapproved_id  TEXT REFERENCES preapproved_map (id),
  ctwa_clid       TEXT,
  campaign_id     TEXT,
  campaign_name   TEXT,
  adset_id        TEXT,
  adset_name      TEXT,
  ad_id           TEXT,
  ad_name         TEXT,
  platform        TEXT,
  placement       TEXT,
  ad_account      TEXT CHECK (ad_account IN ('usd', 'egp')),
  clicked_at      TEXT NOT NULL,
  touch           TEXT NOT NULL CHECK (touch IN ('first', 'subsequent')),
  created_at      TEXT NOT NULL,
  created_by      TEXT,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);
CREATE INDEX idx_ads_attribution_family ON ads_attribution (family_id);
CREATE INDEX idx_ads_attribution_preapproved ON ads_attribution (preapproved_id);
CREATE INDEX idx_ads_attribution_ad ON ads_attribution (ad_id);
CREATE INDEX idx_ads_attribution_clicked_at ON ads_attribution (clicked_at);
CREATE UNIQUE INDEX uq_ads_attribution_first ON ads_attribution (family_id) WHERE touch = 'first' AND deleted_at IS NULL;

-- ===== referrals — الأسرة اتترشحت مرة واحدة بس
CREATE TABLE referrals (
  id                  TEXT PRIMARY KEY,
  referrer_family_id  TEXT NOT NULL REFERENCES families (id),
  referred_family_id  TEXT NOT NULL REFERENCES families (id),
  reward_status       TEXT NOT NULL DEFAULT 'open' CHECK (reward_status IN ('open', 'approved', 'paid')),
  reward_value        INTEGER CHECK (reward_value IS NULL OR reward_value >= 0),   -- بالسنت/القرش (TODO §١٤ س٦)
  reward_currency     TEXT CHECK (reward_currency IN ('USD', 'EGP')),
  approved_by         TEXT REFERENCES users (id),
  approved_at         TEXT,
  created_at          TEXT NOT NULL,
  created_by          TEXT,
  updated_at          TEXT NOT NULL,
  deleted_at          TEXT,
  CHECK (referrer_family_id <> referred_family_id),
  CHECK (reward_status = 'open' OR (approved_by IS NOT NULL AND reward_value IS NOT NULL AND reward_currency IS NOT NULL))
);
CREATE UNIQUE INDEX uq_referrals_referred ON referrals (referred_family_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_referrals_referrer ON referrals (referrer_family_id);
CREATE INDEX idx_referrals_approved_by ON referrals (approved_by);

-- ===== audit_log: trigger الإخفاء بقى بيقبل المسح المتداخل وجوه المصفوفات (ملاحظات تغطية مهمة ٣).
-- 0004 كان بيقارن المفاتيح top-level بس. دلوقتي لكل عمود (before_json/after_json):
--   - NULL يفضل NULL، أو النص مايتغيرش خالص.
--   - object/array: نفس الشكل بالظبط (نفس المسارات ونفس أنواع الحاويات، json_tree)، وكل قيمة يا زي ما هي،
--     يا '[REDACTED]' لقيمة مش null تحت مفتاح من حقول التصريح (المفتاح نفسه أو أي أب ليه في المسار).
--   (json_tree بيكتب المفاتيح اللي فيها _ بين علامتين: $."parent_name" — عشان كده الشكلين.)
-- DELETE لسه ممنوع دايمًا (audit_log_no_delete من 0002).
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
