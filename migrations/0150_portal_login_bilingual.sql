-- 0150: إيميل الدخول للبوابة بالنسختين (قرار أحمد ٥:٣١ م): عربي وإنجليزي في نفس الرسالة،
-- والإنجليزي هو الافتراضي؛ الأسرة اللي لغتها عربي (families.language = 'ar') بتتبعتلها النسخة العربية الأول.
-- الترتيب بيتم في الكود بفاصل «---» بين النسختين، فالقالب هنا تسجيل للنص المعتمد بس.
UPDATE email_templates
   SET subject = 'Your Wahy Academy sign-in link · رابط الدخول لوحي أكاديمي',
       body = 'Assalamu alaikum {parent_first_name},

Use this link to open your family page at Wahy Academy. It works once and expires in 30 minutes:
{link}

If you did not ask for it, you can ignore this email.

Wahy Academy

---

السلام عليكم {parent_first_name}،

استخدم الرابط ده لفتح صفحة أسرتك في وحي أكاديمي. الرابط بيفتح مرة واحدة وبينتهي بعد 30 دقيقة:
{link}

لو ما طلبتوش، ممكن تتجاهل الإيميل ده.

وحي أكاديمي',
       updated_at = '2026-12-04T00:00:00.000Z'
 WHERE template_key = 'portal_login';
