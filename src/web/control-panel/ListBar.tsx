import type { ReactNode } from 'react';
import { Pager, type PagerProps } from './Pager';

/**
 * List navigation summary: result count and pager only.
 * The view switcher belongs to Odoo's native control-panel-navigation slot.
 */
export type ListBarProps = { pager?: PagerProps | null; count?: ReactNode };

export function ListBar({ pager, count }: ListBarProps) {
  return <div className="control-panel-listbar">
    {count != null && <span className="control-panel-count" role="status">{count}</span>}
    {pager ? <Pager {...pager} /> : null}
  </div>;
}
