-- أداء: فهرس على starts_at لوحده. استعلامات الحصص بالفترة الزمنية من غير مدرس/اشتراك/حالة
-- مكانتش بتستفيد من الفهارس المركبة (البادئة فيها teacher_id / subscription_id / status). إضافة فقط، آمنة على بيانات موجودة.
CREATE INDEX IF NOT EXISTS idx_lessons_starts_at ON lessons (starts_at);
