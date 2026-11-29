// حارس الإرسال (CLAUDE.md §١٠ «قيد واتساب على أمريكا» + §٧ قاعدة ٨) — دالة نقية، نفس الحارس للإرسال الفردي والشريحة.
import type { SendBlock, TemplateCategory } from './keys';

export interface SendFacts {
  closed: boolean;
  optedOut: boolean;
  phone: string | null;
  /** false = الرقم متعلم إنه مش واتساب. null = مش معروف (بيتبعت). */
  hasWhatsapp: boolean | null;
  window24hUntil: string | null;
  window72hUntil: string | null;
}
export interface SendKind { kind: 'text' | 'template'; category: TemplateCategory | null }

export function windowOpen(f: Pick<SendFacts, 'window24hUntil' | 'window72hUntil'>, now: Date): boolean {
  const t = now.getTime();
  return [f.window24hUntil, f.window72hUntil].some((w) => !!w && Date.parse(w) > t);
}

/** null = مسموح. المنع بيتسجل بسببه. */
export function sendBlock(f: SendFacts, m: SendKind, now: Date): SendBlock | null {
  if (f.closed) return 'family_closed';
  if (f.optedOut) return 'opt_out';
  if (!f.phone || f.hasWhatsapp === false) return 'no_whatsapp';
  const open = windowOpen(f, now);
  // رسالة حرة برّا شباك الـ ٢٤ ساعة (أو ٧٢ من إعلان) ممنوعة من واتساب نفسه — قالب بس.
  if (m.kind === 'text' && !open) return 'window_closed';
  // ميتا موقفة القوالب التسويقية لأرقام US من أبريل ٢٠٢٥: برّا الشباك ممنوع في الكود.
  if (m.kind === 'template' && m.category === 'marketing' && f.phone.startsWith('+1') && !open) return 'us_marketing_block';
  return null;
}
