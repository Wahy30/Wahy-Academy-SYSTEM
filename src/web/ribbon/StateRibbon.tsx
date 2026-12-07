
/**
 * شريط حالة مايل في ركن السجل — زي شريط «مدفوع» في أودو، بتنسيق حديث (طلب المالك 7 ديسمبر 2026).
 *
 * عرض بس، ومشترك لأي سجل: بياخد النص والدرجة من بره، ومبيعرفش حاجة عن الفواتير ولا عن الصلاحيات.
 * النص لازم يجي من مصدر النصوص الواحد بتاع السجل (للفواتير: `billing/settlement-labels.ts`)،
 * والدرجة من التصنيف المشتق — مش من عمود متخزن. حالة مالهاش نص ← متعرضش الشريط خالص.
 *
 * الـCSS متحمّل في `styles.css` (مش هنا) عشان يوصل مع أول رسم للصفحة.
 *
 * الاستخدام: حطه **ابن مباشر** للكارت (مثلًا أول عنصر جوه `FormSheet`). الـCSS بيخلّي الأب
 * `position: relative` لوحده، فمفيش تعديل على الكارت نفسه.
 *
 * المكان زي أودو بالظبط: الركن الأعلى من جهة **نهاية** السطر — الشمال في العربي، اليمين في الإنجليزي —
 * فالعنوان اللي بيبدأ من اليمين مبيتغطاش. تحت 560px بيتحول لوسم مسطح لازق في نفس الركن.
 */
export type RibbonTone = 'success' | 'success-soft' | 'info' | 'danger';

export const RIBBON_TONES: readonly RibbonTone[] = ['success', 'success-soft', 'info', 'danger'];

export type StateRibbonProps = {
  text: string;
  tone: RibbonTone;
  /** بيتقرا لقارئ الشاشة قبل النص، مثلًا «حالة الدفع: مسددة بالكامل». */
  label?: string;
};

/** طول النص بيحدد مقاس الركن والخط، عشان أطول نص («مسوّاة جزئيًا بإشعار دائن») يبان كامل من غير قص. */
export const ribbonSize = (text: string): 'sm' | 'md' | 'lg' | 'xl' => (text.length > 26 ? 'xl' : text.length > 16 ? 'lg' : text.length > 9 ? 'md' : 'sm');

export function StateRibbon({ text, tone, label = 'حالة الدفع' }: StateRibbonProps) {
  return (
    <div className="state-ribbon" data-tone={tone} data-size={ribbonSize(text)} role="note" aria-label={`${label}: ${text}`}>
      <span className="state-ribbon-band" aria-hidden="true">{text}</span>
    </div>
  );
}
