-- 0208 — تعبئة span_id للفترات العابرة لنص الليل القديمة.
--
-- **مش migration.** الميجريشن 0208 بتضيف العمود بس ومبتغيّرش ولا صف.
-- الجملة دي منفصلة وidempotent: تشغيلها مرتين بيدي نفس النتيجة، ومابتلمسش صف واحد أصلاً فيه span_id.
-- متتشغّلش على الستيدجنج غير لما صاحب النظام يقول.
--
-- المعيار (نفس اللي في التصميم المقبول):
--   A.end_local = '24:00' و B.start_local = '00:00' و B.weekday = (A.weekday + 1) % 7
--   ونفس teacher_id ونفس tz، والصفين مش متمسوحين ومفيهمش span_id.
-- لو نصّين اتنين اتنافسوا على نفس الصف (أكتر من مطابقة واحدة) ← الصف بيفضل NULL ومبيتخمنش.
-- span_id بيتولّد من id النص الأول: 'SPAN' + أول 22 حرف منه = 26 حرف [0-9A-Z] (نفس CHECK العمود)،
-- فالنتيجة ثابتة لكل فترة وidempotent من غير أي جدول مؤقت.
-- MATERIALIZED مقصود: من غيره الـCTE بيتحسب لكل صف على حدة، وأول ما الصف الأول ياخد span_id
-- بيخرج من مجموعة المطابقة فيتكتب لوحده والنص التاني يفضل NULL (اتأكد بالتست).

WITH pairs AS MATERIALIZED (
  SELECT a.id AS a_id, b.id AS b_id, 'SPAN' || substr(a.id, 1, 22) AS span
  FROM teacher_availability a
  JOIN teacher_availability b
    ON b.teacher_id = a.teacher_id
   AND b.tz = a.tz
   AND b.weekday = (a.weekday + 1) % 7
   AND b.start_local = '00:00'
   AND b.deleted_at IS NULL
   AND b.span_id IS NULL
  WHERE a.end_local = '24:00'
    AND a.deleted_at IS NULL
    AND a.span_id IS NULL
),
unique_pairs AS MATERIALIZED (
  SELECT * FROM pairs p
  WHERE (SELECT COUNT(*) FROM pairs q WHERE q.a_id = p.a_id) = 1
    AND (SELECT COUNT(*) FROM pairs q WHERE q.b_id = p.b_id) = 1
)
UPDATE teacher_availability
SET span_id = (SELECT span FROM unique_pairs u WHERE u.a_id = teacher_availability.id OR u.b_id = teacher_availability.id)
WHERE span_id IS NULL
  AND id IN (SELECT a_id FROM unique_pairs UNION SELECT b_id FROM unique_pairs);

-- تقرير الحالات الملتبسة (بتتقرا، ومابتغيّرش حاجة): الصفوف اللي ليها أكتر من مطابقة واحدة وفضلت NULL.
-- SELECT a.id, a.teacher_id, a.weekday, a.start_local, a.end_local,
--        (SELECT COUNT(*) FROM teacher_availability b
--          WHERE b.teacher_id=a.teacher_id AND b.tz=a.tz AND b.start_local='00:00' AND b.deleted_at IS NULL
--            AND b.span_id IS NULL AND b.weekday=(a.weekday+1)%7) AS candidates
-- FROM teacher_availability a
-- WHERE a.end_local='24:00' AND a.deleted_at IS NULL AND a.span_id IS NULL;
