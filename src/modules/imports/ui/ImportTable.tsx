import type { ReactNode } from 'react';
import { DataTable } from '../../../web/ui/components';
/** جدول الاستيراد: بياخد حاوية التمرير المشتركة (TableScroll) زي DataTable بالظبط — مفيش scrollport خاص بيه. */
export function ImportTable({label,children}:{label:string;children:ReactNode}){return <DataTable label={label} tableClassName="" scrollClassName="import-scroll">{children}</DataTable>;}
