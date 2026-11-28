-- أسعار الأكاديمية الفعلية (قائمة أحمد، سكرين شوت ٢٨ نوفمبر ٢٠٢٦ ٢:٤٩ ظهرًا): دولار للشهر، بعد خصم الباقات المدمج.
-- ⚠️ للتجربة (staging/test) بس، ومينفعش تتشغل على production قبل تأكيد المالك. مصدرها لقطة شاشة مش مستند موقّع.
-- مقترح من المهندس وChatGPT وGemini، والأرقام من أحمد. ids ثابتة ومعاها تجاهل التكرار. effective_from أحدث من seed الوهمي فيبقى هو الساري.
-- خصم الأخوات والخصم الاستثنائي مش هنا: إعدادات بيضبطها المالك (الافتراضي صفر).
WITH v(key, cents) AS (VALUES
  ('m30_w2', 3200),
  ('m30_w3', 4800),
  ('m30_w4', 6400),
  ('m30_w5', 7000),
  ('m45_w2', 4800),
  ('m45_w3', 7200),
  ('m45_w4', 8400),
  ('m45_w5', 10500),
  ('m60_w2', 6400),
  ('m60_w3', 8400),
  ('m60_w4', 11200),
  ('m60_w5', 14000)
)
INSERT OR IGNORE INTO price_list (id, package_id, currency, amount, effective_from, created_at, created_by, updated_at)
SELECT 'pl_real_' || p.key || '_usd', p.id, 'USD', v.cents, '2026-11-28',
       '2026-11-28T00:00:00.000Z', 'seed:staging-real-prices', '2026-11-28T00:00:00.000Z'
FROM packages p JOIN v ON v.key = p.key WHERE p.id LIKE 'pkg_%';
