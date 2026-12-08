/**
 * وسم الحالة الموحّد (طلب أحمد 7 ديسمبر 2026): الشكل واللون من الكومبوننت، والنص من بره.
 *
 * قرار 8 ديسمبر 2026: عائلات الدرجات اتوحّدت في خريطة واحدة في `tones.ts` — كل حالة
 * (مستند/طلب دفع/اشتراك/تسوية) بتتحوّل لدرجة من خمسة: نجاح · تحذير · خطر · معلومات · محايد.
 * القاعدة: الدرجة بتعني الحالة مش الشاشة، ونفس الحالة بتطلع بنفس الدرجة في كل شاشة.
 * استثناء محمي بقرار مالك (7 ديسمبر 2026): حالات الاشتراك التلاتة ليهم تلات درجات مختلفة
 * (نشط أخضر · موقوف مؤقتًا أصفر · موقوف أحمر) — عشان يتفرّقوا بالعين.
 */
import type { ReactNode } from 'react';
import { badgeTone, type BadgeSize, type StatusTone } from './tones';
import './status-pill.css';

export type { BadgeEmphasis, BadgeSize, DocumentTone, RequestTone, SubscriptionTone, StatusTone } from './tones';

export function StatusPill({ tone, children, size = 'sm', title, wrap }: { tone?: StatusTone; children: ReactNode; size?: BadgeSize; title?: string; wrap?: boolean }) {
  // الدرجة من الخريطة الواحدة — مفيش `data-family` تاني: نفس الحالة بتطلع بنفس الدرجة في كل شاشة.
  return <span className="status-pill" data-tone={badgeTone(tone)} data-size={size} data-wrap={wrap ? 'true' : undefined} title={title}>{children}</span>;
}
