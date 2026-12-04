-- Dot 36 (مراجعة أمنية ٣ ديسمبر): لقطة وقت الطابور لصفوف كود الاستعادة اللي بتتبعت بالإيميل.
-- إضافة فقط: عمودين nullable، من غير backfill، والصفوف القديمة تفضل NULL.
-- الغرض تدقيقي: نقدر نعرف بعدين الكود كان متوجّه لأي عنوان وبأي صلاحيات لحظة ما دخل الطابور.
-- مش إصلاح لثغرة قايمة (الإرسال بيقرأ العنوان الحالي من users لحظة الإرسال)، ومفيش أي قراءة للعمودين غير في العرض التدقيقي.
ALTER TABLE password_reset_codes ADD COLUMN original_address TEXT;
ALTER TABLE password_reset_codes ADD COLUMN permission_snapshot TEXT;
