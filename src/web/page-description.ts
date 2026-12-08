import { createContext, useContext, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

// ترتيب هيدر الصفحة (طلب أحمد 7 ديسمبر 2026): المسار → الوصف → البحث والفلاتر → أدوات العرض → المحتوى.
// الوصف كان بيتطبع جوه محتوى الشاشة، فكان بينزل تحت صف الـpagination. الحل في الطبقة المشتركة:
// PageHeader بيسجّل وصفه هنا، وشريط التحكم بيرسمه في مكانه الصح — مفيش شاشة بتعدّل ترتيبها بنفسها.
// بنسجّل **دالة ترسم** مش الـnode نفسه: الـnode بيتولد جديد كل render، فتخزينه في state كان بيعمل حلقة
// (set → render → node جديد → set …). الدالة بتتقري وقت الرسم وبترجّع آخر نسخة.
export type DescriptionRenderer = () => ReactNode;
type Setter = (render: DescriptionRenderer | null) => void;
export const PageDescriptionCtx = createContext<Setter | null>(null);
/** طلب أحمد 7 ديسمبر (مساءً): صفحة الليست زي أودو — المسار والأزرار والبحث وبعدين الجدول على طول، من غير سطر وصف.
 *  الشل بيعلن هنا إن الصفحة ليست، وPageHeader بيسيب الوصف؛ صفحات السجل والنماذج بتفضل تعرضه. */
export const ListLayoutCtx = createContext(false);

export function usePageDescription(node: ReactNode) {
  const set = useContext(PageDescriptionCtx);
  const latest = useRef(node);
  latest.current = node;
  useEffect(() => {
    if (!set) return;
    const render: DescriptionRenderer = () => latest.current;
    set(render);
    return () => set(null);
  }, [set]);
  return set !== null;
}
