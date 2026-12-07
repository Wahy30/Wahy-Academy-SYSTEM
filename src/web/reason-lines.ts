// منطقة أسباب الأزرار المقفولة (قرار أحمد 7 ديسمبر 2026): الشريط صف أزرار بس — ممنوع أي نص متغير الطول جواه.
// النص مكانه منطقة نص تحته. الأزرار بتسجّل سطورها هنا، والكومبوننت المشترك (FormStatusbar) هو اللي بيرسمها.
import { createContext, useContext } from 'react';

export type ReasonLine = { id: string; label: string; reason: string };
/** تسجيل سطر سبب (أو شيله بـ null) — اللي بيرسم المنطقة هو اللي بيوفرها. */
export type RegisterReasonLine = (line: ReasonLine | null, id: string) => void;

export const ReasonLinesContext = createContext<RegisterReasonLine | null>(null);

/** null = مفيش منطقة أسباب (الزرار بره شريط الحالة) → السطر بيتعرض تحت الزرار زي الأول. */
export const useReasonLines = () => useContext(ReasonLinesContext);
