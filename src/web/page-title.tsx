import { createContext, useContext } from 'react';

/**
 * عنوان الشاشة من المسار: الشل بيحط هنا اسم المسار الحالي (نفس اللي في الشريط)،
 * فأي شاشة مابتمررش `title` بتاخد نفس الاسم من غير ما تكتبه — مصدر واحد للشريط والعنوان.
 */
export const PageTitleCtx = createContext<string | null>(null);
export const usePageTitle = (): string | null => useContext(PageTitleCtx);
