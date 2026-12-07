import type { ReactNode } from 'react';
import { Pager, type PagerProps } from './Pager';
import { ViewToggle, type ViewToggleProps } from './ViewToggle';

/**
 * شريط القايمة الواحد (قرار 7 ديسمبر 2026): بيجمّع **عدّاد النتائج + الترقيم + مفتاح العرض**.
 * التلاتة كل واحد فيهم كومبوننت مستقل بيتاخد لوحده (`Pager` · `ViewToggle`)، والشريط ده بيجمعهم
 * في مكان واحد زي بلوك قايمة الفواتير. الشاشة اللي عايزة جزء تاخده لوحده، مش نسخة يدوية.
 */
export type ListBarProps = { view?: ViewToggleProps; pager?: PagerProps | null; count?: ReactNode };

export function ListBar({ view, pager, count }: ListBarProps) {
  return <div className="control-panel-listbar">
    {count != null && <span className="control-panel-count" role="status">{count}</span>}
    {pager ? <Pager {...pager} /> : null}
    {view ? <ViewToggle {...view} /> : null}
  </div>;
}
