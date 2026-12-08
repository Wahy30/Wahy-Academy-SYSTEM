import { ActionButton, LOCAL_ACTION } from './ActionButton';

/**
 * زرار «راجعت، اسمح بالتعديل / اسمح بمحاولة جديدة» — كومبوننت واحد لكل مواضع الاستئناف بعد المراجعة
 * (قرار المالك ٨ ديسمبر ٢٠٢٦، ١:٥٢ م: «نفس الفعل في ٨ مواضع بـ٣ أشكال و٤ نصوص = ده بالظبط اللي أحمد طلبه»).
 *
 * الفعل واحد في كل موضع: `mutation.resetAfterReview()` بيفكّ قفل الطلب المحلي بعد المراجعة
 * (`src/web/useMutation.ts` — مش نداء سيرفر). اللي بيختلف بين الشاشات هو اللي بيحصل **بعد** فكّ القفل:
 * ترجع خطوة المراجعة، أو تمسح الرسالة، أو تعيد التحميل. عشان كده `onResume` إجبارية —
 * ومفيش أي `if` جوه الكومبوننت بيعرف أنهي شاشة، عشان ما نرجعش لنفس مشكلة الترقيع على مستوى الشاشة.
 *
 * النص من اتنين بس، حسب **اللي بيتفتح**: `edit` = الكتابة، `retry` = محاولة جديدة.
 * الشكل `secondary` للتمانينة (قرار المالك): مش `link` (اللينك بيضيع في النص) ومش شكل المتصفح الافتراضي.
 */
export type ResumeKind = 'edit' | 'retry';

export const RESUME_TEXTS: Record<ResumeKind, string> = {
  edit: 'راجعت البيانات، اسمح بالتعديل',
  retry: 'راجعت الحالة، اسمح بمحاولة جديدة',
};

export function ResumeAfterReview({ kind, detail, onResume, busy }: {
  kind: ResumeKind;
  /** تفصيل اختياري بيتحط بعد النص الأساسي بين قوسين — للمواضع اللي الزرار فيها محتاج يقول هو بيفكّ قفل إيه. */
  detail?: string;
  /** اللي بتعمله الشاشة بعد فكّ القفل. إجبارية: مفيش سلوك افتراضي مخفي. */
  onResume: () => void;
  /** طلب شغّال: الزرار مقفول مؤقتًا (مش عائق، ده انتظار). */
  busy?: boolean;
}) {
  const text = detail ? `${RESUME_TEXTS[kind]} (${detail})` : RESUME_TEXTS[kind];
  return <ActionButton tone="secondary" action={LOCAL_ACTION} reasonVisible={false} busy={busy} label={text} onClick={onResume} />;
}
