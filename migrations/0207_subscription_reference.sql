-- ٠٢٠٧ (٩ ديسمبر ٢٠٢٦، قرار المالك): رقم اشتراك مقروء للأسرة — SUB/YYYY/NNNNN.
-- الرقم بيتولد جوه معاملة الإنشاء (insertSubscription) وبيتخزن نص؛ الـULID يفضل المفتاح الداخلي ومخفي.
-- الفهرس فريد **جزئي** على غير الفاضي: الصفوف اللي من غير رقم (استيراد قديم، أو صف في نص الإنشاء) مش بتتصادم.
ALTER TABLE subscriptions ADD COLUMN reference TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscriptions_reference ON subscriptions(reference) WHERE reference IS NOT NULL;

-- ملء الموجود (ستيدج بس — البرودكشن جدول جديد فاضي، والملء على جدول فاضي بينجح بصفر صفوف وبدون خطأ).
-- السنة = سنة الإنشاء بتوقيت القاهرة تقريبًا (EET +2)، والتسلسل بترتيب created_at ثم id زي ما الخطة قالت.
-- الفرق بين +2 والتوقيت الصيفي المصري بيأثر بس على صفوف اتولدت في ساعة رأس السنة — مش مؤثر على أرقام جديدة
-- (الجديدة بتاخد سنة cairoToday(now) بالتحويل الكامل).
UPDATE subscriptions
SET reference = 'SUB/' || substr(datetime(created_at, '+2 hours'), 1, 4) || '/' ||
  substr('00000' || (
    SELECT COUNT(*) FROM subscriptions s2
    WHERE substr(datetime(s2.created_at, '+2 hours'), 1, 4) = substr(datetime(subscriptions.created_at, '+2 hours'), 1, 4)
      AND (s2.created_at < subscriptions.created_at OR (s2.created_at = subscriptions.created_at AND s2.id <= subscriptions.id))
  ), -5)
WHERE reference IS NULL;
