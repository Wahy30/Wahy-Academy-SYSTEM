-- AUD-011b-B3f: fencing token للـ lease بتاع الـ job.
-- كل claim بيكتب token جديد؛ نتيجة الدفعة (نجاح/فشل) وأثرها بيتكتبوا بس لو الـ token لسه هو نفسه.
-- worker انتهى الـ lease بتاعه وغيره مسكه ← الـ batch كله بيترفض (no-op، 'lost-lease').
ALTER TABLE jobs ADD COLUMN lease_token TEXT;
