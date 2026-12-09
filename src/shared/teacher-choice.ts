// اختيار المدرس (٩ ديسمبر ٢٠٢٦): قاعدة واحدة لكل شاشة بتعرض قايمة مدرسين.
//
// المدرس اللي من غير حساب دخول **بيظهر معطّل بسببه** بدل ما يختفي من القايمة في صمت: الشرط نفسه
// مقصود (المدرس محتاج يوزر يدخل بيه)، والسيرفر بيرفضه بكود `teacher_not_linked`، والفورم بيرفضه
// على الإرسال. الغلط اللي اتصلّح كان الصمت مش الشرط.
//
// الملف ده نقي عن قصد: صفر React، وصفر استيراد من `src/web` أو من أي موديول — عشان شاشات أكتر من
// موديول تستعمله من غير ما تعمل حافة موديول→موديول (بوابة الطبقات: domain→domain).
// نوع `Teacher` نفسه عايش هنا لنفس السبب، و`teachers/ui/validation` بيعيد تصديره زي ما هو.
export interface Teacher { id:string; user_id:string|null; name:string; gender:string; subjects:string[]; languages:string[]; max_weekly_minutes:number; active:boolean; updated_at:string }

/** سبب تعطيل خيار المدرس في أي قايمة اختيار — نص واحد لكل الشاشات. */
export const TEACHER_NO_ACCOUNT_REASON = 'من غير حساب دخول (مش هيقدر يدخل النظام)';

/** المدرس قابل للاختيار في أي قايمة حجز/تعيين: نشط وله حساب دخول مربوط. */
export const teacherBookable = (t: { active: boolean; user_id: string | null }): boolean => t.active && !!t.user_id;

/** خيار المدرس: الكل بيظهر، واللي من غير حساب بيتقفل بسبب مكتوب. */
export const teacherChoice = (t: { id: string; name: string; active: boolean; user_id: string | null }): { key: string; label: string; dir: 'auto'; disabled?: boolean; reason?: string | null } =>
  teacherBookable(t) ? { key: t.id, label: t.name, dir: 'auto' } : { key: t.id, label: t.name, dir: 'auto', disabled: true, reason: TEACHER_NO_ACCOUNT_REASON };

/** خيارات القايمة: القابل للحجز الأول، والمعطّل آخرها — عشان مايبقاش مبعوج في النص. */
export const teacherChoices = (list: readonly { id: string; name: string; active: boolean; user_id: string | null }[]) =>
  [...list].sort((a, b) => Number(!teacherBookable(a)) - Number(!teacherBookable(b))).map(teacherChoice);
