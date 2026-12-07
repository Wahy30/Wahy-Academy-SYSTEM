import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

/**
 * عنوان الشاشة من المسار: الشل بيحط هنا اسم المسار الحالي (نفس اللي في الشريط)،
 * فأي شاشة مابتمررش `title` بتاخد نفس الاسم من غير ما تكتبه — مصدر واحد للشريط والعنوان.
 * م٤: ولما المسار يبقى سجل، الشاشة بتقول اسم السجل من الداتا (`useRecordTitle`) — الاسم وقتها
 * هو اللي بيتعرض بدل اسم المسار العام، ويرجع للأخير أول ما الشاشة تقفل أو المسار يتغيّر.
 */
const TitleCtx = createContext<string | null>(null);
const SetRecordTitleCtx = createContext<((title: string | null) => void) | null>(null);

export const usePageTitle = (): string | null => useContext(TitleCtx);

/** بتتنادى من الشاشة اللي مسارها سجل: بتحط اسم السجل (من الداتا) مكان اسم المسار. */
export function useRecordTitle(title: string | null | undefined) {
  const set = useContext(SetRecordTitleCtx);
  useEffect(() => { set?.(title ?? null); return () => set?.(null); }, [set, title]);
}

export function PageTitleProvider({ route, children }: { route: string | null; children: ReactNode }) {
  const [record, setRecord] = useState<string | null>(null);
  const setRecordTitle = useCallback((title: string | null) => setRecord(title), []);
  // اسم السجل ملك المسار اللي كتبه: أي تنقّل جديد بيبطّله، فمفيش اسم سجل قديم بيلزق على صفحة تانية.
  const lastRoute = useRef(route);
  useEffect(() => { if (lastRoute.current !== route) { lastRoute.current = route; setRecord(null); } }, [route]);
  const title = useMemo(() => record ?? route, [record, route]);
  return <TitleCtx.Provider value={title}><SetRecordTitleCtx.Provider value={setRecordTitle}>{children}</SetRecordTitleCtx.Provider></TitleCtx.Provider>;
}
