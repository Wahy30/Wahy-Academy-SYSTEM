-- 0091 رابط الحصة (قرار أحمد، ٣٠ نوفمبر ٢٠٢٦): حقل اختياري على الحصة عشان زرار «ابدأ الدرس» للمدرس يشتغل.
-- https بس، من غير مسافات، أقصاه ٥٠٠ حرف. الفاضي = مفيش رابط. التحقق الكامل (شكل الـ URL، مفيش user:pass) في الـ service،
-- والـ CHECK هنا خط دفاع تاني لو حد كتب في الجدول من برّه.
-- مش بيانات أسرة شخصية (لينك اجتماع الأكاديمية/المدرس) ← privacy.ts «other». ظهوره في الـ API لأصحاب subscriptions.attendance بس.
ALTER TABLE lessons ADD COLUMN join_url TEXT
  CHECK (join_url IS NULL OR (substr(join_url, 1, 8) = 'https://' AND length(join_url) BETWEEN 12 AND 500 AND instr(join_url, ' ') = 0));
