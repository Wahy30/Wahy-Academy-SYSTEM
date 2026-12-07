-- 0195 (٧ ديسمبر ٢٠٢٦): إبطال حساب بنود المطابقة بعد 0192/0193.
-- 0192 و0193 كل واحد فيهم بينتهي بـ`DELETE FROM reconciliation_issues`، و`computeFingerprint`
-- مش بتقرا الجدول المشتق ده خالص. فإعادة حساب بتحصل بين الميجريشنين (أو بعد 0192 وقبل 0193)
-- بتحفظ بصمة مطابقة للمصدر، والمسح بعدها مش بيبان: العدّاد بيرجع صفر و`can_close` true
-- من غير أي تغيير في الداتا — اللي اترصد على الستيدج ٧ ديسمبر ٢٠٢٦.
-- الرفع ده بيحرّك العدّاد اللي في البصمة، فأول قراءة بعد النشر بتعيد الحساب كامل.
-- الإصلاح الدايم في الكود: `recomputeIfStale` بقى بيقارن عدد صفوف الجدول المحفوظ بالعدد الحالي.
INSERT INTO settings(id,key,value_json,created_at,updated_at)
VALUES('01M8ZR2N5AAAAAAAAAAAAAAAAA','reconciliation.change_seq','1','2026-12-07T00:00:00.000Z','2026-12-07T00:00:00.000Z')
ON CONFLICT(key) DO UPDATE SET value_json=CAST(CAST(settings.value_json AS INTEGER)+1 AS TEXT),updated_at=excluded.updated_at;
DELETE FROM reconciliation_issues;
