import type { ReactNode } from 'react';

// نوع خطوة شريط الحالة في ملف .ts مستقل: الطبقة المشتركة (worker) بتقرا النوع ده من غير ما تلمس مكوّنات .tsx،
// فتيكنكالج العامل مبقاش بيقع على «jsx not set» لمجرد `import type` من ملف واجهة.
export type FormStatusStep<K extends string> = { key: K; label: ReactNode };
