// رسائل مستخدم موحّدة: أي نص بيوصل للمستخدم عربي، والكود بيطابق على الثابت مش على نص حر.
// (طلب 7 ديسمبر 2026: رسالة «record changed since you loaded it; reload» كانت إنجليزي في واجهة عربية.)
export const STALE_WRITE_MESSAGE = 'السجل اتغير من ساعة ما فتحته، حمّل الصفحة تاني';
/** مطابقة متوافقة: بتقبل الرسالة القديمة (English) عشان أي عميل/سجل قديم ما يتكسرش. */
export const isStaleWriteMessage = (message: string): boolean => message === STALE_WRITE_MESSAGE || message === 'record changed since you loaded it; reload';
