import { settlementHeadline } from '../../settlement-labels';
import type { RibbonTone } from '../../../../web/ribbon/StateRibbon';

/**
 * نص ولون شريط الحالة المايل — من التصنيف المشتق (`invoiceState`) مش من العمود المخزّن.
 *
 * قرارات المالك 7 ديسمبر 2026:
 * - المسودة مالهاش شريط خالص.
 * - (٤) «مفتوحة بإشعار دائن» = `settled_by_credit` → «مسوّاة بإشعار دائن»، و(٣) = جزئي + إشعار → «مسوّاة جزئيًا بإشعار دائن».
 * - «مسددة بالكامل» نص المصدر الواحد، مش تتغيّر هنا.
 * - «دفعة معكوسة» **مش هنا**: محتاجة حقل من السيرفر، وممنوع تُخمَّن من `paid`.
 * - أي حالة تانية (`unsettled` / `mixed_settlement`) ← **مفيش شريط**: الشريط الغلط أسوأ من الغايب.
 */
export type InvoiceRibbon = { text: string; tone: RibbonTone };

export function invoiceRibbon(
  document: string | null | undefined,
  settlement: string | null | undefined,
  coverage: { note?: boolean; credit?: boolean } = {},
): InvoiceRibbon | null {
  if (document === 'draft') return null;
  if (document === 'void') return { text: 'ملغاة', tone: 'void' };
  // قرار المالك 7 ديسمبر 2026: ستة نصوص بس (paid · partial · partial+credit · open+credit · void · reversed).
  // أي مستند مش «صادرة» ومش «ملغاة» (مسودة، مستبدلة، أو حقل ناقص) ← صفر شريط، مش نص مخترع.
  if (document !== 'issued') return null;
  if (settlement === 'settled_in_full') return { text: settlementHeadline(settlement, coverage), tone: 'paid' };
  if (settlement === 'settled_by_credit') return { text: settlementHeadline(settlement, coverage), tone: 'credit' };
  if (settlement === 'partially_settled') return { text: settlementHeadline(settlement, coverage), tone: 'partial' };
  return null;
}
