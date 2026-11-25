-- ⚠️ أسعار STAGING مؤقتة ووهمية — مش أسعار حقيقية، وممنوع تتشغل على production.
-- لحد إجابة CLAUDE.md §١٤ س٥ (قائمة الأسعار المؤكدة). الأرقام معادلة وهمية: ١٠ دولار (١٠٠٠ سنت) لكل ساعة أسبوعية × ٤.
-- التشغيل: npm run db:seed:staging  — مرة واحدة: ids ثابتة + INSERT OR IGNORE (تشغيله تاني مبيكررش).
-- الأسعار الحقيقية بتتحط من شاشة billing (مهمة ٩) بسطر جديد بـ effective_from — مش بتعديل السطور دي.
INSERT OR IGNORE INTO price_list (id, package_id, currency, amount, effective_from, created_at, created_by, updated_at)
SELECT 'pl_staging_' || p.key || '_usd', p.id, 'USD', (p.lesson_minutes * p.lessons_per_week * 1000 * 4) / 60, '2026-01-01',
       '2026-11-25T00:00:00.000Z', 'seed:staging-prices', '2026-11-25T00:00:00.000Z'
FROM packages p WHERE p.id LIKE 'pkg_%';
