import { ActionButton } from '../ui/actions/ActionButton';
import { Fragment, useContext, useEffect, useState, type ReactNode, type MouseEvent, type KeyboardEvent, type ComponentType } from 'react';
import { CheckField } from '../form/CheckField';
import './list.css'; // CSS الليست والجداول والكانبان — منقول من styles.css (6 ديسمبر 2026)
import { DataTable, EmptyState, LoadingState } from '../ui/components';
import { TableScroll } from './TableScroll';
import { ListLayoutCtx } from '../page-description';
import { LinkButton } from '../ui/actions';

// الليست الموحد (مواصفة 4 ديسمبر 2026): مكوّن واحد لكل الشاشات — صف 31-34px، خط 13px،
// رأس ثابت، checkbox أول عمود، أعمدة قابلة للترتيب، وكانبان بنفس البيانات على الشاشات الضيقة.
export type SortState = { key: string; dir: 'asc' | 'desc' };
export type ListColumn<T> = { key: string; label: string; render: (row: T) => ReactNode; /** قيمة «تفاصيل» للنص الخام (قرار 8 ديسمبر 2026: «تفاصيل» للقراءة بس، مفيش أزرار جواها). */ renderText?: (row: T) => ReactNode; /** الاسم القديم لنفس الحاجة — لو الاتنين موجودين `renderText` بيكسب. */ value?: (row: T) => ReactNode; sortable?: boolean; width?: string; /** العمود اللي بياخد المساحة الزايدة (توزيع بالمحتوى — طلب أحمد 7 ديسمبر 2026). عمود واحد بس. */ grow?: boolean; align?: 'start' | 'end'; dir?: 'ltr' | 'rtl' | 'auto'; mobileLabel?: string | null; headerScope?: 'col'; rowHeader?: boolean; headerClassName?: string; cellClassName?: string; /** Domain data attributes on the cell itself (e.g. data-id) for legacy adapters that put them on td. */ cellData?: (row: T) => Record<`data-${string}`, string | undefined> };
export type KanbanCard = { title: string; date?: string; amount?: string; badge?: ReactNode; sub?: string; actions?: ReactNode };
export type ListViewProps<T> = {
  label: string;
  rows: readonly T[];
  rowKey: (row: T) => string;
  columns: ListColumn<T>[];
  onOpen?: (row: T) => void;
  /** الضغط على أي مكان في الصف يفتح السجل (قرار أحمد 4 ديسمبر: مفيش عمود إجراء) */
  onRowClick?: (row: T) => void;
  selectable?: boolean;
  selected?: string[];
  onSelect?: (ids: string[]) => void;
  sort?: SortState | null;
  onSort?: (next: SortState) => void;
  view?: 'list' | 'kanban';
  kanban?: (row: T) => KanbanCard;
  /** تجميع حقيقي: بيرجّع اسم المجموعة لكل صف، والمكوّن بيرسم رأس مجموعة قبل صفوفها. */
  groupBy?: (row: T) => string | null;
  empty?: ReactNode;
  /** البيانات لسه بتتحمّل: بنعرض `LoadingState` بدل «مفيش حاجة» لما مفيش صفوف — الفراغ مايتقالش قبل ما نعرف النتيجة. */
  loading?: boolean;
  /** عمود «#» بأرقام الصفوف (طلب أحمد 5 ديسمبر) — بيتثبت مع الهيدر وقت السكرول الأفقي. */
  /** رقم أول صف في الصفحة (offset) عشان الترقيم يكمّل عبر الصفحات. */
  rowOffset?: number;
  /** الأعمدة اللي تفضل ظاهرة في كارت الموبايل. الافتراضي أول عمودين — والباقي جوه «تفاصيل». */
  primaryColumns?: string[];
  /** Reuse DataTable's existing DOM: responsive = mobileCards, plain = original default. */
  tableLayout?: 'compact' | 'responsive' | 'plain';
  /** Preserve domain row emphasis without moving domain predicates into the shared table. */
  tableRowClassName?: (row:T)=>string|undefined;
  tableRowLabel?: (row:T)=>string|undefined;
  /** Domain-supplied summary cells; never aggregate a paged list implicitly. */
  footer?: ReactNode;
  /** Expanded details occupy a separate non-selectable row spanning the actual visible columns. */
  rowDetail?: (row:T)=>ReactNode;
  /** Legacy table presentation adapter; ListView still owns every row and cell. Used only in non-compact layouts. */
  tableAdapter?: ComponentType<{ label: string; mobileCards: boolean; contentSized?: boolean; children: ReactNode }>;
};

/** الافتراضي: ليست على الكمبيوتر وكانبان على الموبايل — نفس المكوّن، القرار على عرض الشاشة. */
export function useDefaultView(): 'list' | 'kanban' {
  const [view, setView] = useState<'list' | 'kanban'>(() => (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 700px)').matches ? 'kanban' : 'list'));
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 700px)');
    const on = () => setView(mq.matches ? 'kanban' : 'list');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return view;
}

function isSurfaceClick(event: MouseEvent<HTMLElement>): boolean {
  const target = event.target;
  return target instanceof Element && event.currentTarget.contains(target) && !target.closest('button,a,input,select,textarea,label,summary,[role="button"],[role="link"],[contenteditable="true"]');
}
function openOnKey(event: KeyboardEvent<HTMLElement>, open: () => void) {
  if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault(); open();
}

export function ListView<T>({ label, rows, rowKey, columns, onOpen, onRowClick, selectable, selected = [], onSelect, sort, onSort, view = 'list', kanban, groupBy, empty, loading, primaryColumns, rowOffset = 0, tableLayout = 'responsive', tableRowClassName, tableRowLabel, footer, rowDetail, tableAdapter: TableAdapter = DataTable }: ListViewProps<T>) {
  // خلية «تفاصيل» بتتولد بس في وضع الكارت (≤٦٤٠px، نفس بريك بوينت list.css).
  // فوق ٦٤٠ كل الأعمدة ظاهرة كأعمدة، فالخلية بتبقى عمود زيادة مش موجود في التصميم — فمش بتترندر أصلًا (قرار 7 ديسمبر 2026).
  // «تفاصيل» بتتولد تحت ١١٥٠px: تحت ٦٤٠ الكارت بياخد العمودين الأولين، وبين ٦٤٠ و١٠٠٠ الجدول بيعرض الأعمدة الأساسية بس والباقي جوه «تفاصيل».
  // فوق ١٠٠٠ كل الأعمدة ظاهرة كأعمدة، فمفيش خلية زيادة في الـDOM (قرار 8 ديسمبر 2026).
  const [narrow, setNarrow] = useState(() => (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 1149px)').matches) ?? false);
  useEffect(() => { const q = typeof window !== 'undefined' ? window.matchMedia?.('(max-width: 1149px)') : null; if (!q) return; const on = () => setNarrow(q.matches); q.addEventListener('change', on); return () => q.removeEventListener('change', on); }, []);
  const toggle = (id: string) => onSelect?.(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]);
  const selectedSet = new Set(selected), pageIds = rows.map(rowKey), pageIdSet = new Set(pageIds);
  const allSelected = rows.length > 0 && pageIds.every(id => selectedSet.has(id));
  const someSelected = pageIds.some(id => selectedSet.has(id));
  const selectPage = () => onSelect?.(allSelected ? selected.filter(id => !pageIdSet.has(id)) : [...new Set([...selected, ...pageIds])]);
  const responsive = tableLayout === 'responsive';
  // كارت الموبايل: أول عمودين (أو اللي الشاشة تختاره) ظاهرين، والباقي جوه «تفاصيل».
  const primaryKeys = primaryColumns ?? columns.slice(0, 2).map(c => c.key);
  const moreColumns = columns.filter(c => !primaryKeys.includes(c.key));
  const nextSort = (key: string): SortState => ({ key, dir: sort?.key === key && sort.dir === 'asc' ? 'desc' : 'asc' });
  // التحميل قبل الفراغ: الشاشات اللي بترسم الليست قبل وصول البيانات كانت بتقول «مفيش بيانات» وهي بتجيب.
  if (loading && !rows.length) return <div className="list-view" data-view={view}><LoadingState/></div>;
  const columnCount = columns.length + (selectable ? 1 : 0);
  const emptyNode = empty ?? <EmptyState message="مفيش حاجة هنا. جرّب تغيّر الفلتر أو البحث."/>;
  // كانبان: نص الفراغ لوحده. جدول: الهيدر يفضل ظاهر وصف حالة واحد بيقول المطلوب — مفيش جدول برأس فاضي من غير كلام.
  if (!rows.length && view === 'kanban') return <div className="list-view" data-view="kanban" role="list" aria-label={label}>{emptyNode}</div>;
  // عدّاد كل مجموعة (مواصفة أودو §3: الرأس بيعرض «اسم المجموعة (العدد)»)
  const groupCount = new Map<string, number>();
  if (groupBy) for (const row of rows) { const g = groupBy(row); if (g) groupCount.set(g, (groupCount.get(g) ?? 0) + 1); }
  const groupText = (g: string) => `${g} (${groupCount.get(g) ?? 0})`;
  // صفوف الليست مع رؤوس المجموعات: رأس واحد لكل مجموعة (مش رأس قبل كل صف)،
  // والصفوف بتتلم جوه مجموعتها بترتيب ظهور المجموعة الأول — زي أودو §3.
  const items: ({ g: string } | { r: T })[] = [];
  if (groupBy) {
    const order: string[] = [];
    const buckets = new Map<string, T[]>();
    for (const row of rows) {
      const g = groupBy(row);
      if (!g) { items.push({ r: row }); continue; }
      if (!buckets.has(g)) { buckets.set(g, []); order.push(g); }
      buckets.get(g)!.push(row);
    }
    for (const g of order) { items.push({ g }); for (const row of buckets.get(g)!) items.push({ r: row }); }
  } else for (const row of rows) items.push({ r: row });
  // رقم كل صف على الشاشة (مع offset الصفحة) — بيظهر في عمود «#» وفي كارت الموبايل.
  if (view === 'kanban' && kanban) {
    return <div className="list-view" data-view="kanban" role="list" aria-label={label}>
      {items.map(item => 'g' in item ? <p key={'g:' + item.g} className="lv-group" role="presentation">{groupText(item.g)}</p> : (() => {
        const row = item.r, card = kanban(row);
        return <div role="listitem" key={rowKey(row)} className="lv-card" tabIndex={onOpen ? 0 : undefined} onClick={onOpen ? e => { if (isSurfaceClick(e)) onOpen(row); } : undefined} onKeyDown={onOpen ? e => openOnKey(e, () => onOpen(row)) : undefined}>
          <div className="lv-card-top">{selectable && <span className="lv-card-select"><CheckField layout="inline" ariaLabel="تحديد الصف" checked={selectedSet.has(rowKey(row))} onChange={() => toggle(rowKey(row))}/></span>}<strong>{card.title}</strong>{card.date && <span className="lv-card-date">{card.date}</span>}</div>
          {card.amount && <div className="lv-card-amount">{card.amount}</div>}
          <div className="lv-card-bottom">{card.badge}{card.sub && <span className="lv-card-sub">{card.sub}</span>}{card.actions}</div>
        </div>;
      })())}
    </div>;
  }
  const content = <>
      <thead><tr>
        {selectable && <th className="lv-check"><CheckField layout="inline" ariaLabel="تحديد كل الصفوف" checked={allSelected} indeterminate={someSelected && !allSelected} onChange={selectPage} /></th>}
        {columns.map(c => <th key={c.key} scope={c.headerScope} data-more={primaryKeys.includes(c.key)?undefined:''} style={c.width ? { width: c.width } : undefined} className={[c.align === 'end' ? 'lv-end' : '', c.grow ? 'lv-grow' : '', c.headerClassName ?? ''].filter(Boolean).join(' ') || undefined} aria-sort={sort?.key === c.key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
          {c.sortable && onSort ? <ActionButton shape="legacy" reasonVisible={false} className="lv-sort" onClick={() => onSort(nextSort(c.key))} label={<>{c.label}{sort?.key === c.key && <span aria-hidden="true">{sort.dir === 'asc' ? ' ↑' : ' ↓'}</span>}</>} /> : c.label}
        </th>)}
      </tr></thead>
      <tbody>
        {!rows.length && <tr className="lv-empty-row"><td colSpan={columnCount}>{emptyNode}</td></tr>}
        {items.map(item => 'g' in item ? <tr key={'g:' + item.g} className="lv-group-row"><td colSpan={columnCount}>{groupText(item.g)}</td></tr> : (() => {
          const row = item.r, id = rowKey(row), extraClass = tableRowClassName?.(row), detail=rowDetail?.(row);
          return <Fragment key={id}><tr aria-label={tableRowLabel?.(row)} className={[selected.includes(id) ? 'lv-selected' : '', onRowClick ? 'lv-clickable' : '', extraClass ?? ''].join(' ').trim() || (extraClass === '' ? '' : undefined)} tabIndex={onRowClick ? 0 : undefined} onClick={onRowClick ? e => { if (isSurfaceClick(e)) onRowClick(row); } : undefined} onKeyDown={onRowClick ? e => openOnKey(e, () => onRowClick(row)) : undefined}>
            {selectable && <td className="lv-check"><CheckField layout="inline" ariaLabel="تحديد الصف" checked={selected.includes(id)} onChange={() => toggle(id)} /></td>}
            {columns.map((c, i) => {const Cell=c.rowHeader?'th':'td';return <Cell {...c.cellData?.(row)} data-more={primaryKeys.includes(c.key)?undefined:''} scope={c.rowHeader?'row':undefined} key={c.key} data-label={c.mobileLabel === null ? undefined : c.mobileLabel ?? (responsive ? c.label : undefined)} dir={c.dir} className={[c.align === 'end' ? 'lv-end' : '', c.grow ? 'lv-grow' : '', c.cellClassName ?? ''].filter(Boolean).join(' ') || undefined}>
              {(() => { const v = i === 0 && onOpen && !onRowClick ? <LinkButton type="button" onClick={() => onOpen(row)}>{c.render(row)}</LinkButton> : c.render(row); return v == null || v === false || v === '' ? <span data-empty-cell /> : v; })()}
            </Cell>;})}
            {moreColumns.length>0 && narrow && <td className="lv-more" colSpan={moreColumns.length}>
              <details><summary>تفاصيل</summary>
                <dl>{moreColumns.map(c => <div key={c.key}><dt>{c.label}</dt><dd>{(c.renderText ?? c.value ?? c.render)(row)}</dd></div>)}</dl>
              </details>
            </td>}
          </tr>{detail!=null&&detail!==false&&<tr><td colSpan={columns.length+(selectable?1:0)}>{detail}</td></tr>}</Fragment>;
        })())}
      </tbody>
      {footer!==undefined&&<tfoot>{footer}</tfoot>}
  </>;
  // التوزيع بالمحتوى بيتفعّل بس لما القايمة بتعلن عمود مرن — القوايم التانية زي ما هي بالحرف.
  const contentSized = columns.some(c => c.grow);
  return tableLayout === 'compact' ? <CompactListTable label={label} contentSized={contentSized}>{content}</CompactListTable>
    : <TableAdapter label={label} mobileCards={responsive} contentSized={contentSized}>{content}</TableAdapter>;
}

function CompactListTable({label,children,contentSized}:{label:string;children:ReactNode;contentSized?:boolean}){const listLayout=useContext(ListLayoutCtx);return <TableScroll label={label} className="list-view" view="list"><table className="lv-table" aria-label={label} data-sizing={contentSized?'content':undefined} data-density={listLayout?'list':undefined}>{children}</table></TableScroll>;}
