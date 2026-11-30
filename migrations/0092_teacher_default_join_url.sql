-- 0092 الرابط الافتراضي للمدرس (قرار أحمد، ٣٠ نوفمبر ٢٠٢٦): المدرس بيحط رابط حصته بنفسه، والافتراضي على مستوى المدرس.
-- الحصة اللي مفيش عليها رابط خاص بيها بتستخدم رابط مدرسها. نفس قواعد 0091 (https بس، من غير مسافات، ١٢–٥٠٠ حرف).
-- مش بيانات أسرة ← privacy.ts «other». بيظهر بس لأصحاب subscriptions.attendance (المبيعات لأ).
ALTER TABLE teachers ADD COLUMN default_join_url TEXT
  CHECK (default_join_url IS NULL OR (substr(default_join_url, 1, 8) = 'https://' AND length(default_join_url) BETWEEN 12 AND 500 AND instr(default_join_url, ' ') = 0));
