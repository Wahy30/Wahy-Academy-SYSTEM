// حالات الانتظار المشتركة (مرحلة D): اسم واحد للزر اللي بيتنفّذ، وسكلتون واحد للبيانات اللي بتتقرأ.
// الزر بيفضل في مكانه وبيتقفل من الشاشة؛ اللي بيتغيّر هنا إن اسمه بيقول «بيتنفّذ…» بدل ما يفضل «حفظ» وهو مش شغال.
import type { ReactNode } from 'react';

export type PendingProps = { busy: boolean; children: ReactNode; busyLabel?: string };

export function Pending({ busy, children, busyLabel = 'بيتنفّذ…' }: PendingProps) {
  return busy ? <span data-pending="true">{busyLabel}</span> : <>{children}</>;
}

/** صفوف السكلتون اللي كانت جوه LoadingState — بتتستخدم لوحدها لما الجدول نفسه هو اللي بيقرأ. */
export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  const count = Number.isFinite(rows) ? Math.max(1, Math.trunc(rows)) : 1;
  return <div className="skeleton" aria-hidden="true">{Array.from({ length: count }, (_, i) => <span key={i} className="skeleton-row" />)}</div>;
}
