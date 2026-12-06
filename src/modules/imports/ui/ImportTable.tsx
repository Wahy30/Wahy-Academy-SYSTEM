import type { ReactNode } from 'react';
/** جدول الاستيراد: نفس الغلاف القديم (import-scroll برأس ثابت وارتفاع محدود)، والصفوف من الليست الموحد (B). */
export function ImportTable({label,children}:{label:string;children:ReactNode}){return <div className="import-scroll"><table aria-label={label}>{children}</table></div>;}
