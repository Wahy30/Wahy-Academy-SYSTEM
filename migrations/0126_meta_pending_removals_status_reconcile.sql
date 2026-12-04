-- تدقيق ٣٤ N6 / مراجعة Gemini: 0124 اتعدّل نصه بعد ما staging طبّقت النسخة القديمة. بدل ما نعتمد على إن النسختين نفس النتيجة، ده ترحيل لقدّام (إضافي ومتكرر بأمان) بيوصّل أي قاعدة — staging أو إنتاج أو جديدة — لنفس الحالة، من غير ما يفتح أي صف أو يمسح هاشات.
-- حالة السجل لازم تطابق إقفاله: المقفول مش pending، والمفتوح مش confirmed_removed (ميتا لسه ماأكدتش).
UPDATE meta_pending_removals SET status = 'confirmed_removed' WHERE completed_at IS NOT NULL AND status = 'pending';
UPDATE meta_pending_removals SET status = 'pending' WHERE completed_at IS NULL AND status = 'confirmed_removed';
