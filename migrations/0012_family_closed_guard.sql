-- 0012_family_closed_guard: مراجعة ChatGPT (أ) — مفيش سطر جديد في الجداول التابعة على كارت ممسوح أو مدموج.
-- السبب: addChild/addContact/answerQuestion/addObjection مبيعملوش optimistic check على الأسرة، فلو اتنفذوا في نفس
-- لحظة الدمج كان السطر ممكن يفضل على الكارت المقفول (لا الدمج نقله ولا الإخفاء شافه). دلوقتي الـ batch كله يترفض.
-- (0010 بيفضل زي ما هو — الكارت المتخفي ليه triggers بتاعته.)
CREATE TRIGGER family_contacts_closed_insert BEFORE INSERT ON family_contacts
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND deleted_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
CREATE TRIGGER children_closed_insert BEFORE INSERT ON children
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND deleted_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
CREATE TRIGGER qualification_answers_closed_insert BEFORE INSERT ON qualification_answers
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND deleted_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
CREATE TRIGGER family_objections_closed_insert BEFORE INSERT ON family_objections
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND deleted_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
CREATE TRIGGER ads_attribution_closed_insert BEFORE INSERT ON ads_attribution
WHEN EXISTS (SELECT 1 FROM families WHERE id = NEW.family_id AND deleted_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
CREATE TRIGGER referrals_closed_insert BEFORE INSERT ON referrals
WHEN EXISTS (SELECT 1 FROM families WHERE id IN (NEW.referrer_family_id, NEW.referred_family_id) AND deleted_at IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'family_closed'); END;
