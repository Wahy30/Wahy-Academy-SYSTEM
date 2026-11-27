import type { ReactNode } from 'react';
import { DataTable, EmptyState, ErrorState, LoadingState, StatusBadge } from '../../../web/components';
import type { Resource } from '../../../web/useResource';
import { moneyText } from './money';
export const statusLabels:Record<string,string>={open:'مفتوحة',partial:'مدفوعة جزئيًا',paid:'مدفوعة',void:'ملغاة',pending:'قيد المراجعة',confirmed:'مؤكدة',rejected:'مرفوضة'};
export function Badge({status}:{status:string}){return <span className={'billing-status billing-status-'+status}><StatusBadge>{statusLabels[status]??'غير متاحة'}</StatusBadge></span>;}
export function Money({amount,currency}:{amount:unknown;currency:unknown}){return <bdi className="billing-money" dir="ltr">{moneyText(amount,currency)}</bdi>;}
export function Unavailable({children}:{children:ReactNode}){return <span className="billing-unavailable"><span className="billing-unavailable-title">غير متاح حاليًا</span><small>{children}</small></span>;}
export function Result<T>({resource,reload,children}:{resource:Resource<T>;reload:()=>void;children:(data:T)=>ReactNode}){
  if(resource.status==='error')return <ErrorState message={resource.message} retry={reload}/>;
  if(resource.status==='ready')return <>{children(resource.data)}</>;
  return <LoadingState/>;
}
export function Table({label,children}:{label:string;children:ReactNode}){return <div className="billing-scroll" role="region" aria-label={label} tabIndex={0}><DataTable label={label}>{children}</DataTable></div>;}
export function Pager({count,next,onBack,onNext}:{count:number;next:string|null;onBack:()=>void;onNext:(cursor:string)=>void}){
  return <div className="billing-pager"><button type="button" className="billing-secondary" disabled={count===0} onClick={onBack}>السابقة</button><span>صفحة {(count+1).toLocaleString('ar-EG')}</span><button type="button" className="billing-secondary" disabled={!next} onClick={()=>{if(next)onNext(next);}}>التالية</button></div>;
}
export function AllocationList({items,currency}:{items:readonly {invoice_id:string;amount:number;status?:string}[];currency:string}){
  return items.length?<Table label="تخصيصات الدفعة"><thead><tr><th scope="col">الفاتورة</th><th scope="col">المبلغ المخصص</th><th scope="col">الحالة بعد التسجيل</th></tr></thead><tbody>{items.map(a=><tr key={a.invoice_id}><td><bdi className="billing-id">{a.invoice_id}</bdi></td><td><Money amount={a.amount} currency={currency}/></td><td>{a.status?<Badge status={a.status}/>:'—'}</td></tr>)}</tbody></Table>:<EmptyState message="لا توجد تخصيصات معروضة."/>;
}
