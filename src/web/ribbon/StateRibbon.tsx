import type { CSSProperties } from 'react';
import './state-ribbon.css';

/**
 * شريط حالة مايل في ركن المستند (طلب المالك 7 ديسمبر 2026).
 *
 * عرض بس: بياخد النص واللون من بره، ومبيعرفش حاجة عن الصلاحيات ولا عن التصنيف.
 * النص واللون بيتحسبوا في `invoice-ribbon.ts` من التصنيف المشتق (`invoiceState`) مش من العمود المخزّن.
 * قاعدة المالك: حالة مالهاش مصدر في التصنيف ← **مفيش شريط**. الشريط الغلط أسوأ من الغايب.
 */
export type RibbonTone = 'paid' | 'partial' | 'credit' | 'void';

/**
 * جدول واحد: الحالة ← اللون (قرار المالك 7 ديسمبر 2026). اللون بيتحط على العنصر كمتغيّر،
 * والـCSS بيقراه — فمفيش نسختين من نفس اللون في ملفين.
 * success/danger/info من أودو 14.
 * **الجزئي `#5cb85c` مش لون أودو، وهو مقصود** (قرار المالك 7 ديسمبر 2026 بعد سؤالي): أودو بتستخدم نفس
 * `#28a745` لـ«مدفوعة» و«سداد جزئي» والفرق عندها في النص بس. إحنا محتاجين الحالتين يبانوا مختلفين بعين
 * الموظف، و`#5cb85c` هو `$green` في Bootstrap 4 (نفس عيلة ألوان أودو). **مش غلطة ومتغيّرهوش** من غير قرار.
 */
export const RIBBON_COLOR: Record<RibbonTone, string> = {
  paid: '#28a745',
  partial: '#5cb85c',
  credit: '#17a2b8',
  void: '#dc3545',
};

export type StateRibbonProps = { text: string; tone: RibbonTone; label?: string };

// الحجم بطول النص (من مرجع أودو): > ١٥ حرف ← ١٢px · > ١٠ ← ١٥px · غير كده ١٨px.
const sizeOf = (text: string) => (text.length > 15 ? 'sm' : text.length > 10 ? 'md' : 'lg');

export function StateRibbon({ text, tone, label = 'حالة الدفع' }: StateRibbonProps) {
  return (
    <div className={`state-ribbon state-ribbon--${tone} state-ribbon--${sizeOf(text)}`} role="note" aria-label={`${label}: ${text}`} style={{ '--ribbon-bg': RIBBON_COLOR[tone] } as CSSProperties}>
      <span>{text}</span>
    </div>
  );
}
