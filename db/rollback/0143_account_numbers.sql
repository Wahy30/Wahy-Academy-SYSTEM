-- رجوع 0143 (يدوي، مش بيتطبق تلقائيًا — مكانه بره migrations/ عشان wrangler مايطبقهوش).
-- ترتيب الرجوع: 0144 الأول (بيرجّع أسماء الحسابات الإنجليزية)، وبعده 0143 (بيشيل عمود number).
-- اللي بيعمله: يشيل الفهرس الفريد idx_ledger_accounts_number، وبعدها يشيل عمود number من ledger_accounts.
-- الأكواد (code) والأنواع والصفوف ما بتتلمسش: العمود بس هو اللي بيتشال، فالحسابات تفضل زي ما هي.
-- اتجرب محليًا: DROP COLUMN بينجح حتى مع وجود trigger ledger_ledger_accounts_no_rewrite، لأن الـtrigger بيراقب UPDATE مش إعادة بناء الجدول.
DROP INDEX IF EXISTS idx_ledger_accounts_number;
ALTER TABLE ledger_accounts DROP COLUMN number;
