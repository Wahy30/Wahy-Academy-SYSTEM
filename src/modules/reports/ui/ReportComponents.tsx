import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useState, type ReactNode, type FormEvent } from 'react';
import { EmptyState, ErrorState, FilterBar, MonthField, ResourceResult, StatusBadge, ltrIsolate, monthLabel } from '../../../web/ui/components';
import { DateField } from '../../../web/ui/components';
import { formatDate, numberText } from '../../../web/format';
import type { Resource } from '../../../web/useResource';
import { validMonth, validRange, type Measure, type Sample } from './client';
import { LinkButton } from '../../../web/ui/actions';
export { numberText, percentText } from '../../../web/format';
export function NumberValue({value,unit,signed=false}:{value:Measure|undefined;unit?:string;signed?:boolean}){return typeof value!=="number"||!Number.isFinite(value)?<span className="reports-unavailable">مش متاح</span>:<span className="reports-number">{unit==='%'?<bdi>{numberText(value,signed)+'%'}</bdi>:<><bdi>{numberText(value,signed)}</bdi>{unit&&<small>{unit}</small>}</>}</span>;}
export function SampleView({sample}:{sample:Sample|null|undefined}){return sample?<span className="reports-sample"><span>العينة: <NumberValue value={sample.count}/></span>{sample.small_sample&&<span className="reports-small"><StatusBadge tone="warning">عينة صغيرة</StatusBadge></span>}</span>:<span className="reports-sample">حجم العينة: <span className="reports-unavailable">مش متاح</span></span>;}
export function MetricFrame({label,children,sample,tone='neutral'}:{label:string;children:ReactNode;sample?:Sample|null;tone?:'neutral'|'positive'|'warning'}){return <article className={'reports-metric reports-tone-'+tone}><h4>{label}</h4><div className="reports-metric-value">{children}</div>{sample!==undefined&&<SampleView sample={sample}/>}</article>;}
export function Metric({label,value,unit,sample,tone='neutral'}:{label:string;value:Measure;unit?:string;sample?:Sample|null;tone?:'neutral'|'positive'|'warning'}){return <MetricFrame label={label} sample={sample} tone={tone}><NumberValue value={value} unit={unit}/></MetricFrame>;}
export function GapPanel({items}:{items:readonly {label:string;value:null;why:string}[]}){return <section className="reports-gaps"><h3>مؤشرات لسه مش متاحة</h3><div className="reports-gap-grid">{items.map(item=><div key={item.label}><strong>{item.label}</strong><NumberValue value={item.value}/><p>{item.why}</p></div>)}</div></section>;}
export function ReportResult<T>({resource,reload,children}:{resource:Resource<T>;reload:()=>void;children:(data:T)=>ReactNode}){
  return <ResourceResult resource={resource} reload={reload} wrapError={state=><div className="reports-state reports-state-error"><h3>معرفتش أحمّل التقرير.</h3>{state}</div>} wrapLoading={state=><div className="reports-state">{state}<div className="reports-skeleton" aria-hidden="true"><span/><span/><span/></div></div>}>{children}</ResourceResult>;
}
export function ReportEmpty({message}:{message:string}){return <div className="reports-state"><strong>مفيش بيانات للفترة</strong><EmptyState message={message}/></div>;}
export function MonthFilter({month,onApply,onRefresh}:{month:string;onApply:(month:string)=>void;onRefresh:()=>void}){
  const [draft,setDraft]=useState(month),[error,setError]=useState(false);
  function apply(e:FormEvent){e.preventDefault();if(!validMonth(draft)){setError(true);return;}setError(false);if(draft===month)onRefresh();else onApply(draft);}
  return <form noValidate onSubmit={apply}><FilterBar><MonthField label="الشهر (القاهرة)" value={draft} onChange={v=>{setDraft(v);setError(false);}}/><ActionButton shape="legacy" reasonVisible={false} className="primary-action" type="submit" label={<>عرض التقرير</>} /></FilterBar>{error&&<ErrorState message="اختار شهر صحيح."/>}</form>;
}
export { defaultRange } from './periods';
export function RangeFilter({range,onApply,onRefresh}:{range:{from:string;to:string};onApply:(range:{from:string;to:string})=>void;onRefresh:()=>void}){
  const [from,setFrom]=useState(range.from),[to,setTo]=useState(range.to),[error,setError]=useState(false);
  function apply(e:FormEvent){e.preventDefault();if(!validRange(from,to)){setError(true);return;}setError(false);if(from===range.from&&to===range.to)onRefresh();else onApply({from,to});}
  return <form noValidate onSubmit={apply}><FilterBar><DateField label="من يوم" required value={from} onChange={v=>{setFrom(v);setError(false);}}/><DateField label="إلى يوم (مش شامل)" required value={to} onChange={v=>{setTo(v);setError(false);}}/><ActionButton shape="legacy" reasonVisible={false} type="submit" className="primary-action" label={<>عرض التقرير</>} /></FilterBar><p className="reports-note">بتوقيت القاهرة · الحد الأقصى 31 يوم · يوم النهاية مش محسوب.</p>{error&&<ErrorState message="الفترة لازم تكون موجبة وبحد أقصى 31 يوم."/>}</form>;
}
export function Period({from,to,month}:{from?:string;to?:string;month?:string}){return <p className="reports-period">{month?<>الشهر: <bdi>{monthLabel(month)}</bdi></>:<>{formatDate(from, '') && formatDate(to, '') ? <>الفترة: {ltrIsolate(formatDate(from))} إلى {ltrIsolate(formatDate(to))} (غير شامل)</> : null}</>} <span>· توقيت القاهرة</span></p>;}
export function Bars({items,label,onSelect}:{items:readonly {label:string;value:Measure;tone?:string;sample?:Sample|null;note?:ReactNode}[];label:string;onSelect?:(index:number)=>void}){
  const max=Math.max(0,...items.map(i=>i.value??0));
  return <section className="reports-bars" aria-label={label}>{items.map(item=><div className="reports-bar-row" key={item.label}><div className="reports-bar-header"><span>{item.label}</span>{onSelect?<LinkButton type="button" aria-label={'فتح قايمة أسر ' + item.label} onClick={()=>onSelect(items.indexOf(item))}><NumberValue value={item.value}/></LinkButton>:<NumberValue value={item.value}/>}</div>{item.value!==null&&<div className="reports-bar-track" aria-hidden="true"><span className={item.tone??''} style={{width:(max>0?Math.min(100,Math.max(0,item.value/max*100)):0)+'%'}}/></div>}{item.sample!==undefined&&<SampleView sample={item.sample}/>}{item.note&&<p className="reports-bar-note">{item.note}</p>}</div>)}</section>;
}
