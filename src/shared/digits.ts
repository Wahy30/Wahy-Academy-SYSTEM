/**
 * الأرقام العربية — قاعدة واحدة للسيستم كله (قرار المنسق، ٨ ديسمبر ٢٠٢٦).
 *
 * كانت مكتوبة في تلات أماكن: `web/form/messages.ts`، و`modules/core/auth.ts`، و`modules/assistant/prompt.ts`.
 * القاعدة بتتغيّر في مكان واحد بس — ده الملف.
 *
 * ليه ملف لوحده ومش جوه `shared/arabic.ts`: `arabic.ts` بيستورد `./months`، وفي `components.tsx`
 * تعليق موثّق إن استيراده من الشاشات سحب الموديول جوه تشانك الدخول. الملف ده **مالوش أي استيراد**
 * عن قصد، فبيستوردوه الوركر والويب من غير ما يسحبوا حاجة معاه. متدمجوش في `arabic.ts`.
 */
export const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** 120 ← «١٢٠». أي حاجة تانية بترجع زي ما هي. */
export const arabicDigits = (value: string | number): string =>
  String(value).replace(/\d/g, digit => ARABIC_DIGITS[Number(digit)]!);
