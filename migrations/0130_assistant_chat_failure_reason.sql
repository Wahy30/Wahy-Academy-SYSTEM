-- سبب فشل سؤال المساعد: كود قصير من قائمة ثابتة، من غير أي نص من السؤال أو الرد.
-- إضافة فقط: عمود nullable، من غير backfill، والصفوف القديمة تفضل NULL.
ALTER TABLE assistant_chats ADD COLUMN failure_reason TEXT CHECK (failure_reason IS NULL OR failure_reason IN ('inactive','names_overflow','ai_disabled','budget','no_model','unavailable','no_answer'));
