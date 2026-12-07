import type { ReactNode } from 'react';
import { TableScroll } from '../../../web/list/TableScroll';
/** جدول الاستيراد: بياخد حاوية التمرير المشتركة (TableScroll) زي DataTable بالظبط — مفيش scrollport خاص بيه. */
export function ImportTable({label,children}:{label:string;children:ReactNode}){return <TableScroll label={label} className="import-scroll"><table aria-label={label}>{children}</table></TableScroll>;}
