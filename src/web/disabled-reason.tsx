import { useId } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
/** B8: سبب تعطيل الزرار لازم يبقى سطر ظاهر في الواجهة (الموبايل مفيهوش hover)، مش title بس. */
export function DisabledReason({ id, tone, children }: { id: string; tone?: 'warn'; children?: ReactNode }) {
  return <p id={id} role="status" className={tone === 'warn' ? 'disabled-reason warn' : 'disabled-reason'}>{children}</p>;
}
/** ربط الزرار بالسطر: aria-describedby لما فيه سبب، وtitle كزيادة للديسكتوب. */
export const reasonAttrs = (reason: string | null, id: string) => (reason ? { 'aria-describedby': id, title: reason } : {});

/**
 * قاعدة أحمد (7 ديسمبر 2026، بعد القياس): سبب الزرار المقفول **نص ظاهر** جنبه أو تحته، مش title بس —
 * الموبايل مفيهوش hover. الزرار وسطر السبب بيتولدوا من هنا، فمفيش شاشة تقدر تنسى السطر.
 */
export function ReasonedButton({ reason, reasonId, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { reason: string | null; reasonId?: string }) {
  // المعرّف بيتولد هنا لو الشاشة ماديتهوش — فمفيش شاشة مضطرة تفكر في aria-describedby.
  const auto = useId();
  const id = reasonId ?? auto;
  // السطر بيتحط تحت الزرار دايمًا (عمود)، حتى لو الأزرار في صف flex — مش جنبه على نفس السطر.
  return <span className="reasoned-button">
    <button {...rest} {...reasonAttrs(reason, id)}>{children}</button>
    {reason ? <DisabledReason id={id}>{reason}</DisabledReason> : null}
  </span>;
}
