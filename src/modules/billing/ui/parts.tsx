import type { ReactNode } from 'react';
import { DataTable, EmptyState, ErrorState, LoadingState, StatusBadge } from '../../../web/components';
import { DisabledReason, reasonAttrs } from '../../../web/disabled-reason';
import type { Resource } from '../../../web/useResource';
import { moneyText } from './money';
/** رِلي المنسق 7:36 م: فاتورة مرحّلة مرجعها null = خطأ داتا يتسجّل في السيرفر، ومكان الرقم شرطة طويلة منفردة (مش رقم مخترع). الاستثناء الوحيد المسموح به لقاعدة م216. */
export const noInvoiceReference = '\u2014';
export const statusLabels:Record<string,string>={open:'مفتوحة',partial:'مدفوعة جزئيًا',paid:'مدفوعة',void:'ملغي',draft:'مسودة',pending:'قيد المراجعة',confirmed:'مؤكدة',rejected:'مرفوضة'};
// قرار أحمد (رِلي المنسق 2:43 ص): شارات الفاتورة والسداد لها تسمياتها — «مفتوحة/مدفوعة» للفلاتر والسجل بس.
export const settlementLabels:Record<string,string>={open:'غير مسددة',partial:'مسددة جزئيًا',paid:'مسددة بالكامل',void:'ملغي',draft:'مسودة'};
export const invoiceDocLabels:Record<string,string>={open:'صادرة',partial:'صادرة',paid:'صادرة',void:'ملغي',draft:'مسودة'};
export function SettlementBadge({status}:{status:string}){return <span className={'billing-status billing-status-'+status}><StatusBadge>{settlementLabels[status]??'غير متاحة'}</StatusBadge></span>;}
export function InvoiceDocBadge({status}:{status:string}){return <span className={'billing-status billing-status-'+status}><StatusBadge>{invoiceDocLabels[status]??'غير متاحة'}</StatusBadge></span>;}
export function Badge({status}:{status:string}){return <span className={'billing-status billing-status-'+status}><StatusBadge>{statusLabels[status]??'غير متاحة'}</StatusBadge></span>;}
export function Money({amount,currency}:{amount:unknown;currency:unknown}){return <bdi className="billing-money" dir="ltr">{moneyText(amount,currency)}</bdi>;}
export function Unavailable({children}:{children:ReactNode}){return <span className="billing-unavailable"><span className="billing-unavailable-title">غير متاح حاليًا</span><small>{children}</small></span>;}
export function Result<T>({resource,reload,children}:{resource:Resource<T>;reload:()=>void;children:(data:T)=>ReactNode}){
  if(resource.status==='error')return <ErrorState message={resource.message} retry={reload}/>;
  if(resource.status==='ready')return <>{children(resource.data)}</>;
  return <LoadingState/>;
}
export function Table({label,children,className,mobileCards}:{label:string;children:ReactNode;className?:string;mobileCards?:boolean}){return <div className={'billing-scroll'+(className?' '+className:'')} role="region" aria-label={label} tabIndex={0}><DataTable label={label} mobileCards={mobileCards}>{children}</DataTable></div>;}
// Automatic mode uses the responsive styles. An explicit view renders only that presentation.
export type ResponsiveRow = {
  id: string;
  familyId: string;
  heading: ReactNode;
  values: readonly ReactNode[];
  action?: ReactNode;
  noId?: boolean;
};
export function ResponsiveRows({ label, headingLabel, columns, actionLabel, rows, view }: {
  label: string;
  headingLabel: string;
  columns: readonly string[];
  actionLabel?: string;
  rows: readonly ResponsiveRow[];
  view?: 'table' | 'cards';
}) {
  return <>
    {view !== 'cards' && <div className="billing-desktop-rows" data-view={view}>
      <Table label={label}>
        <thead><tr>
          <th scope="col">{headingLabel}</th>
          {columns.map(column => <th key={column} scope="col">{column}</th>)}
          {actionLabel && <th scope="col">{actionLabel}</th>}
        </tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td data-id={row.noId ? undefined : row.id} data-family-id={row.noId ? undefined : row.familyId}>
            {row.heading}
          </td>
          {columns.map((column, index) => <td key={column}>{row.values[index]}</td>)}
          {actionLabel && <td>{row.action ?? null}</td>}
        </tr>)}</tbody>
      </Table>
    </div>}
    {view !== 'table' && <div className="billing-mobile-rows" data-view={view} role="list" aria-label={label}>
      {rows.map(row => <article className="billing-row-card" role="listitem" key={row.id}>
        <header className="billing-row-card-heading">{row.heading}</header>
        <dl>{columns.map((column, index) => <div key={column}><dt>{column}</dt><dd>{row.values[index]}</dd></div>)}</dl>
        {row.action != null && <footer className="billing-card-actions">{row.action}</footer>}
      </article>)}
    </div>}
  </>;
}
export function UnavailableInline(){return <span className="billing-unavailable-inline">غير متاح</span>;}
export function Pager({count,next,onBack,onNext}:{count:number;next:string|null;onBack:()=>void;onNext:(cursor:string)=>void}){
  // سبب التعطيل مكتوب في سطر ظاهر (B8) — واحد بس في المرة.
  const why = count === 0 && !next ? 'مفيش صفحات تانية.' : count === 0 ? 'دي أول صفحة.' : !next ? 'مفيش صفحة تالية.' : null;
  return <div className="billing-pager"><button type="button" className="billing-secondary" disabled={count===0} {...reasonAttrs(why, 'pager-reason')} onClick={onBack}>السابقة</button><span>صفحة {(count+1).toLocaleString('ar-EG-u-nu-latn')}</span><button type="button" className="billing-secondary" disabled={!next} {...reasonAttrs(why, 'pager-reason')} onClick={()=>{if(next)onNext(next);}}>التالية</button>{why && <DisabledReason id="pager-reason">{why}</DisabledReason>}</div>;
}
// رقم الفاتورة المقروء بدل المعرّف الداخلي؛ ولو مش موجود «غير متاح» (أحمد 1:11 ص).
export function AllocationList({items,currency,label='تخصيصات الدفعة'}:{items:readonly {invoice_id:string;invoice_reference?:string|null;amount:number;status?:string}[];currency:string;label?:string}){
  return items.length?<Table label={label}><thead><tr><th scope="col">الفاتورة</th><th scope="col">المبلغ المخصص</th><th scope="col">الحالة بعد التسجيل</th></tr></thead><tbody>{items.map(a=><tr key={a.invoice_id}><td>{a.invoice_reference?<bdi className="billing-id" dir="ltr">{a.invoice_reference}</bdi>:<UnavailableInline/>}</td><td><Money amount={a.amount} currency={currency}/></td><td>{a.status?<SettlementBadge status={a.status}/>:null}</td></tr>)}</tbody></Table>:<EmptyState message="لا توجد تخصيصات معروضة."/>;
}
