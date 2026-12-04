import type { ReactNode } from 'react';
/** B8: سبب تعطيل الزرار لازم يبقى سطر ظاهر في الواجهة (الموبايل مفيهوش hover)، مش title بس. */
export function DisabledReason({ id, tone, children }: { id: string; tone?: 'warn'; children?: ReactNode }) {
  return <p id={id} role="status" className={tone === 'warn' ? 'disabled-reason warn' : 'disabled-reason'}>{children}</p>;
}
/** ربط الزرار بالسطر: aria-describedby لما فيه سبب، وtitle كزيادة للديسكتوب. */
export const reasonAttrs = (reason: string | null, id: string) => (reason ? { 'aria-describedby': id, title: reason } : {});
