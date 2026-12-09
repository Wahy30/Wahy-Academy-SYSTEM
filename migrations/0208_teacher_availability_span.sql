-- 0208 — الفترة العابرة لنص الليل: عمود يربط نصّيها ببعض.
-- التخزين صفين **تصميم مقصود** (CHECK end_local > start_local بيمنع صف واحد عابر للنص)،
-- والعيب كان في العرض والتعديل والحذف. `span_id` بيمنع نص يتيم.
--
-- **صفر صفوف بتتغير في الـmigration دي**: العمود بيتضاف NULL لكل الصفوف الموجودة.
-- الـbackfill (لو اشتغل) جملة منفصلة idempotent على الستيدج، مش هنا.
--
-- الفهرس الفريد الجزئي: نصّي الفترة دايمًا في يومين مختلفين (weekday و (weekday+1)%7)،
-- فالفهرس بيمنع صف تالت يدخل نفس الـspan في نفس اليوم، وبيمنع تكرار نص.
ALTER TABLE teacher_availability ADD COLUMN span_id TEXT
  CHECK (span_id IS NULL OR (length(span_id) = 26 AND span_id NOT GLOB '*[^0-9A-Z]*'));

CREATE UNIQUE INDEX ux_teacher_availability_span_day
  ON teacher_availability (span_id, weekday)
  WHERE span_id IS NOT NULL AND deleted_at IS NULL;
