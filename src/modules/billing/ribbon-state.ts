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
export type SettlementTone = Exclude<RibbonTone, 'danger'>;
export type DocumentTone = 'draft' | 'posted' | 'cancel';
export type RibbonState = { text: string; tone: RibbonTone };

/** درجة حالة التسوية — الخريطة الوحيدة في السيستم (القايمة وصفحة الفاتورة وشريط الحالة والبيان). */
export const settlementTone = (s: string | null | undefined): SettlementTone | undefined =>
  s === 'settled_in_full' ? 'success' : s === 'partially_settled' ? 'success-soft' : s === 'settled_by_credit' ? 'info' : undefined;
/** درجة حالة المستند — ألوان شارة أودو 14 (Bootstrap 4): مسودة info · صادرة success · ملغاة danger. */
export const documentTone = (d: string | null | undefined): DocumentTone => d === 'draft' ? 'draft' : d === 'void' ? 'cancel' : 'posted';

/**
 * درجة وسم التسوية في الجداول (قرار أحمد 7 ديسمبر 2026): نفس خريطة الشريط، وزائد حالة واحدة —
 * «تسوية مختلطة» أصفر عشان تفرق عن «غير مسددة» اللي فاضلة رمادي. مش خريطة تانية: مشتقة من `settlementTone`.
 */
export const settlementPillTone = (s: string | null | undefined): SettlementTone | 'warning' | undefined =>
  settlementTone(s) ?? (s === 'mixed_settlement' ? 'warning' : undefined);

export function invoiceRibbonState(
  document: string | null | undefined,
  settlement: string | null | undefined,
  coverage: { note?: boolean; credit?: boolean } = {},
): RibbonState | null {
  if (document === 'void') return { text: documentText('void'), tone: 'danger' };
  if (document !== 'issued') return null;
  const tone = settlementTone(settlement);
  if (!tone) return null;
  return { text: settlementHeadline(settlement, coverage), tone };
}
