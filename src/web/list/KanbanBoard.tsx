import type { ReactNode } from 'react';
import './list.css';

export type KanbanBoardProps<C,R> = {
  label: string; columns: readonly C[]; columnKey: (column:C)=>string; columnLabel: (column:C)=>string;
  cardsForColumn: (column:C)=>readonly R[]; cardKey: (card:R)=>string; renderCard: (card:R)=>ReactNode;
  renderSummary?: (column:C,cards:readonly R[])=>ReactNode; renderFooter?: (column:C)=>ReactNode; empty?: ReactNode;
};
/** Shared grouped board presentation. Legacy class names retain existing responsive CSS. No domain state, permissions, paging or movement logic. */
export function KanbanBoard<C,R>({label,columns,columnKey,columnLabel,cardsForColumn,cardKey,renderCard,renderSummary,renderFooter,empty}:KanbanBoardProps<C,R>) {
  return <div className="sales-board" aria-label={label}>{columns.map(column=>{const cards=cardsForColumn(column);return <section className="sales-column" key={columnKey(column)} aria-label={columnLabel(column)}>
    <header><h3>{columnLabel(column)}</h3>{renderSummary?.(column,cards)}</header>
    {cards.length===0&&empty}{cards.map(card=><article className="sales-kanban-card" key={cardKey(card)}>{renderCard(card)}</article>)}
    {renderFooter?.(column)}
  </section>;})}</div>;
}
