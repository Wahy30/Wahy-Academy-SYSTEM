import type { ReactNode } from 'react';
import type { BadgeTone } from '../ui/status/tones';
import { FormStatusbar, type FormStatusStep } from './FormStatusbar';

/**
 * شريط حالة السجل الموحّد (موجة ٤، قرار 7 ديسمبر 2026): **شريط واحد لكل شاشات السجل** — نفس الحبات
 * ونفس فتحة الإجراءات ونفس أسباب الأزرار المقفولة اللي في `FormStatusbar`، بس بواجهة واحدة بتاخد
 * الخطوات والحالية والليبل. ممنوع أي شاشة تعمل غلاف محلي لنفس الشريط (كان فيه `InvoiceStatusBar`).
 * الشاشات اللي مالهاش حالات متحطش الشريط خالص، مش شريط فاضي.
 */
export function RecordStatusBar<K extends string>({ steps, active, label, actionsLabel = 'إجراءات السجل', badge, tone, children }: {
  steps: readonly FormStatusStep<K>[];
  active: K;
  label: string;
  actionsLabel?: string;
  badge?: ReactNode;
  /** درجة الحالة الحالية: بتلوّن الحالة النشطة في الهيدر. من غيرها تفضل بلون البراند زي الأول. */
  tone?: BadgeTone;
  children?: ReactNode;
}) {
  return <FormStatusbar states={steps} activeKey={active} statusLabel={label} actionsLabel={actionsLabel} badge={badge} tone={tone}>{children}</FormStatusbar>;
}
