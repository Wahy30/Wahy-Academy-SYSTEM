import type { ReactNode } from 'react';
import type { Page } from '../access';
import type { PageArgs } from '../hash-route';
import type { CursorPagerProps } from './CursorPager';

export type Crumb = { label: string; page?: Page; args?: PageArgs };
export type PagerInfo = { from: number; to: number; total?: number; /** شرح الفرق بين عدد الصفوف والإجمالي (مثال: مسودات فوق القائمة) */ note?: string; canPrev: boolean; canNext: boolean; onPrev: () => void; onNext: () => void; prevReason?: string | null; nextReason?: string | null };
/** طرق العرض الثلاثة زي أودو 19 (بند 3 عند أحمد): قائمة (جدول) / كانبان (كروت) / نموذج (سجل مفتوح). */
export type ViewMode = 'list' | 'kanban' | 'form';
/** شريحة فلتر نشط: بتظهر في الشريط باسم الفلتر وقيمته، و× بيشيل الفلتر ده بس (مش كل الفلاتر). */
export type Facet = { id: string; label: string; value?: string; onRemove: () => void };
/** تصدير CSV: بيصدّر الصفوف الظاهرة بعد الفلاتر، ومفيش تصدير من غير سبب واضح لو مش متاح. */
export type ExportInfo = { label?: string; onExport: () => void; reason?: string | null };
export type PanelConfig = {
  onFocusResults?: () => void;
  record?: Crumb;
  /** وصف الصفحة — بيرسمه الشريط تحت المسار وفوق البحث (ترتيب واحد لكل الشاشات). */
  description?: ReactNode;
  /** مسار مخصص (شاشات أعمق من «صفحة + سجل»)، بيحل محل المسار الافتراضي كله. */
  crumbs?: Crumb[];
  /** زرار الإنشاء الأساسي (زي «جديد» في أودو): أول زرار في الصف قبل التصدير، من كمبوننت ActionButton. */
  create?: ReactNode;
  actions?: ReactNode;
  search?: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; numeric?: boolean };
  filters?: ReactNode;
  grouping?: { value: string; options: { value: string; label: string }[]; onChange: (v: string) => void };
  facets?: Facet[];
  export?: ExportInfo;
  pager?: PagerInfo;
  /** عدّاد النتائج اللي بيظهر في شريط القايمة جنب الترقيم. */
  count?: ReactNode;
  /** Opaque cursor history is supplied by the domain; no guessed offsets or totals. */
  cursorPager?: CursorPagerProps;
  /** المبدّل بيعرض بس الطرق اللي الشاشة بتعلنها؛ غير كده بيظهر معطّل بسبب مكتوب (قاعدة أسباب التعطيل عند أحمد). */
  view?: { mode: ViewMode; available?: ViewMode[]; onChange: (m: ViewMode) => void };
};
