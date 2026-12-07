-- 0197 (٧ ديسمبر ٢٠٢٦): أداء — رقم الميجريشن اتغيّر مرتين: 0175 (محجوز بـ0175_lessons_backfilled_at)
-- ثم 0194 (مطبّق فعلًا على الستيدج قبل الـPR، فتغيير رقمه كان هيخلي الملف يتخطّى)، وأخيرًا 0197 = أول رقم فاضي بعد 0196.
-- أداء — جدول jobs بيكبر على طول (مفيش تنظيف)، وكذا استعلام بيدوّر بالنوع ويرتّب بالتاريخ:
--   حالة النسخ الاحتياطي (drive-backup: type=?1 ORDER BY created_at DESC LIMIT 1)،
--   آخر سحب لصرف ميتا (meta/connection: type='meta.pullDailySpend' ... ORDER BY created_at DESC,id DESC LIMIT 1)،
--   منع تكرار متابعة اليوم (followup-cadence: type=?1 AND json_extract(payload_json,'$.date')=?2)،
--   وعدّاد الفاشل لكل نوع في صحة السيستم.
-- الخطة قبل: SCAN jobs (+ TEMP B-TREE للترتيب). بعد: SEARCH jobs USING INDEX idx_jobs_type_created (type=?).
-- إضافة فقط: مفيش تغيير في بيانات ولا في سلوك.
CREATE INDEX IF NOT EXISTS idx_jobs_type_created ON jobs (type, created_at, id);

-- قايمة التجارب (trials/service.ts list): ORDER BY starts_at, id LIMIT — من غير فلتر كانت SCAN trials + TEMP B-TREE،
-- وبفلتر الحالة كانت TEMP B-TREE لآخر عمود. نفس علاج الحصص في 0147 و0153 بالظبط.
-- (status, starts_at, id) بيغطي القديم (status, starts_at) كبادئة، فالقديم بيتشال زي ما 0147 شال المكرر.
CREATE INDEX IF NOT EXISTS idx_trials_starts_id ON trials (starts_at, id);
CREATE INDEX IF NOT EXISTS idx_trials_status_starts_id ON trials (status, starts_at, id);
DROP INDEX IF EXISTS idx_trials_status_starts;

-- عمود الـKanban (families/queries.ts boardCardsStatement): stage_key = ? ORDER BY next_step_at, id LIMIT —
-- كانت بتجيب كل كروت المرحلة وترتبها في TEMP B-TREE (مرحلة زي «محادثة جديدة» فيها آلاف بعد استيراد المحادثات القديمة).
-- الفهرس ده بيرجّع أول صفحة من الفهرس على طول، ونفس الكلام لـ«عرض المزيد» بالـcursor. بيغطي (stage_key) القديم كبادئة.
CREATE INDEX IF NOT EXISTS idx_families_stage_next ON families (stage_key, next_step_at, id);
DROP INDEX IF EXISTS idx_families_stage;

-- دخول بوابة ولي الأمر بالإيميل (portal/service.ts): WHERE lower(trim(email)) = ?1 كانت بتلف على كل الأسر في كل طلب دخول.
-- فهرس على نفس التعبير بالظبط بيخليها SEARCH.
CREATE INDEX IF NOT EXISTS idx_families_email_norm ON families (lower(trim(email)));
