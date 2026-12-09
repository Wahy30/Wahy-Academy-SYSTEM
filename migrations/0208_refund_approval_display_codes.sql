-- 0208 (٩ ديسمبر ٢٠٢٦، طلب الأب ٢:٥٧ م): كود الموافقة قصير ومقروء جانب البصمة. الرقم 0208 مش 0207 —
-- 0207 محجوز لـ`0207_subscription_reference.sql` في #171 (مرجع الاشتراك)، والأرقام مش مساحة اسم حرة.
-- العيب اللي الحل ده بيقفله: كود الموافقة كان UUID ٣٦ محرف بيتولّد في المتصفح وبيتعرض مرة واحدة على شاشة
-- اللي اعتمد. لو التاب اتقفل قبل ما يبعت الكود للشخص اللي هيسجّل المرتجع، الموافقة تفضل معلّقة ومحدش يعرف
-- مفتاحها، ومفيش مسار لاسترجاعه.
-- الحل: السيرفر بيولّد كود ٨ محارف من أبجدية من غير محارف متشابهة (0/O و 1/I/L) ويتخزن جانب البصمة،
-- وبيظهر في قايمة الموافقات المستنية. البحث والتنفيذ لسه بالبصمة (`idempotency_key_hash`)، والكود طريقة عرض
-- ومفتاح كتابة للشخص المسمّى بس — مش بديل عن البصمة في التخزين ولا في الحمايات.
-- الباكتفيل (قرار الأب): كل صف قديم بياخد كود في نفس الميجريشن، مش عند أول قراءة.
-- الجدول عليه `billing_refund_approvals_no_update` من 0029 (منع تعديل صف موافقة)، فالـUPDATE محتاج شيله
-- وإرجاعه بنفس النص حرفيًا. اللي بيتغيّر عمود الكود الجديد بس: مفيش مبلغ ولا بصمة ولا قبول بيتلمس،
-- ومفيش صف بيتشال.
-- الكود في الـbackfill بيتولّد من `randomblob` مش من الـid: الـid ULID بيبدأ بوقت، ف٨ محارف من آخره
-- كانت هتدي كود متوقّع لو صفوف اتولدت في نفس المللي ثانية. 0→G و1→H عشان مفيش محرفين متشابهين في المخرج.
ALTER TABLE refund_approvals ADD COLUMN display_code TEXT
  CHECK(display_code IS NULL OR (length(display_code)=8 AND display_code NOT GLOB '*[^23456789ABCDEFGHJKMNPQRSTUVWXYZ]*'));
DROP TRIGGER billing_refund_approvals_no_update;
UPDATE refund_approvals SET display_code=substr(replace(replace(upper(hex(randomblob(4))),'0','G'),'1','H'),1,8) WHERE display_code IS NULL;
CREATE UNIQUE INDEX idx_refund_approvals_display_code ON refund_approvals(display_code);
CREATE TRIGGER billing_refund_approvals_no_update BEFORE UPDATE ON refund_approvals
BEGIN SELECT RAISE(ABORT,'billing_refund_append_only'); END;
