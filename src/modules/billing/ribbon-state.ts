// حالة شريط الركن (StateRibbon) للفاتورة: النص من مصدر النصوص الواحد (`settlement-labels`)،
// والدرجة من التصنيف المشتق اللي السيرفر بيبعته. الشاشة بتنادي دالة واحدة — مفيش منطق حالة فيها،
// ومفيش نص مكتوب في الشاشة (قرار المنسق 7 ديسمبر 2026).
//
// الستة اللي ليهم شريط، بنفس نصوص المالك المقيسة على ٢٣٠ فاتورة على الستيدج:
//   ملغاة (danger) · مسددة بالكامل (success) · مسوّاة جزئيًا [بإشعار دائن / برصيد مطبّق] (success-soft)
//   · مسوّاة بإشعار دائن (info).
// المسودة وغير المسددة والتسوية المختلطة: مفيش شريط خالص.
import { documentText, settlementHeadline } from './settlement-labels';

export type RibbonTone = 'success' | 'success-soft' | 'info' | 'danger';
export type RibbonState = { text: string; tone: RibbonTone };

export function invoiceRibbonState(
  document: string | null | undefined,
  settlement: string | null | undefined,
  coverage: { note?: boolean; credit?: boolean } = {},
): RibbonState | null {
  if (document === 'void') return { text: documentText('void'), tone: 'danger' };
  if (document !== 'issued') return null;
  if (settlement === 'settled_in_full') return { text: settlementHeadline(settlement), tone: 'success' };
  if (settlement === 'partially_settled') return { text: settlementHeadline(settlement, coverage), tone: 'success-soft' };
  if (settlement === 'settled_by_credit') return { text: settlementHeadline(settlement), tone: 'info' };
  return null;
}
