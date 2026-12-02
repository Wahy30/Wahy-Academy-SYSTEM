-- ربط مرحلة الإزالة بلقطة الفحص المبكر (مراجعة R1-02 + H-02): عدد الأعضاء النشطين وقت الفحص قبل أي إدخال،
-- عشان وقف الأمان في مرحلة الإزالة يحسب النسبة على الجمهور اللي اتقيّم فعلًا مش على عدد متضخم بإدخالات التشغيل.
ALTER TABLE meta_audience_runs ADD COLUMN preflight_active_count INTEGER CHECK (preflight_active_count IS NULL OR preflight_active_count >= 0);
