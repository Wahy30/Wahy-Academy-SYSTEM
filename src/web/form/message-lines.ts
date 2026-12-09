/**
 * شكل الرسالة حسب مكانها (قرار المنسق ٩ ديسمبر ٢٠٢٦).
 *
 * القاعدة: الرسالة اللي تحت خانة بتتقرا وانت ماشي، فبتفضل سطر واحد فيه السبب والخطوة.
 * الرسالة اللي على مستوى البانل بتتقرا وانت واقف، فبتتقسم سطرين: السبب، وبعده الخطوة.
 * سطرين تحت خانة واحدة الشكل بيبقى أتقل من الغلط نفسه.
 *
 * ملاحظة (٩ ديسمبر ٢٠٢٦): الرسالة الطويلة تحت خانة ضيقة مشكلة نص مش مشكلة عرض. لو رسالة خانة
 * عدّت الحد المعقول للحروف، التصرف الصح إن النص نفسه يتقصّر، مش إنه يتقسم سطرين.
 */
import { formMessage, type FormMessageContext, type FormMessageKey } from './messages';

/** مفاتيح البانل: هي الوحيدة اللي بتتقسم سطرين. القايمة صريحة ومقصودة، مش استنتاج من النص. */
const PANEL_TWO_LINE = new Set<FormMessageKey>(['formRejected', 'groupTooMany']);

export type MessageSurface = 'field' | 'panel';

/**
 * سطور الرسالة الجاهزة للعرض.
 * سطر واحد للخانة، وسطرين للبانل في المفاتيح اللي في `PANEL_TWO_LINE`.
 * التقسيم عند أول نقطة: السبب قبلها، والخطوة بعدها. مفيش نقطة يعني سطر واحد زي ما هو.
 */
export function messageLines(key: FormMessageKey, context: FormMessageContext, surface: MessageSurface): string[] {
  const text = formMessage(key, context);
  if (surface !== 'panel' || !PANEL_TWO_LINE.has(key)) return [text];
  const cut = text.indexOf('. ');
  if (cut === -1) return [text];
  return [text.slice(0, cut + 1), text.slice(cut + 2)];
}
