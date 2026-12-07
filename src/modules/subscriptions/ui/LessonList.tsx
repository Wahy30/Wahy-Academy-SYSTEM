import { useState, type FormEvent } from 'react';
import { EmptyState, ErrorState, FilterBar, StatusBadge, ltrIsolate } from '../../../web/components';
import { DateField } from '../../../web/components';
import { ListView, type ListColumn } from '../../../web/list/ListView';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { FilterSelect, filterFacets, optionLabel, type FilterOption } from '../../../web/control-panel/FilterControls';
import { labelFor } from '../../../web/labels';
import { clock12Text, formatDate } from '../../../web/format';
import { useDirectory } from '../../../web/directory';
import type { Me } from '../../../web/api';
import { LESSON_STATUS_KEYS, LIST_LIMIT_MAX } from '../keys';
import { validLessonQuery } from './validation';
import { TimeSide } from './TimeSide';
import { StartLessonButton } from './LessonLink';
import type { Lesson, LessonLabels, LessonQuery, Limited } from './types';
import { LESSON_STATUS_TONES } from '../keys';
export function LessonFilters({query,labels,own,onApply}:{query:LessonQuery;labels:LessonLabels;own:boolean;onApply:(q:LessonQuery)=>void}){
  const [draft,setDraft]=useState(query),[invalid,setInvalid]=useState(false);
  function update<K extends keyof LessonQuery>(k:K,v:LessonQuery[K]){setDraft(d=>({...d,[k]:v}));}
  function submit(e:FormEvent){e.preventDefault();if(!validLessonQuery(draft)){setInvalid(true);return;}setInvalid(false);onApply(draft);}
  const statusOptions:FilterOption[]=LESSON_STATUS_KEYS.map(k=>({value:k,label:labelFor(labels.lesson_statuses,k)}));
  // Active applied filters as removable chips; removing one re-applies the rest (server query unchanged).
  // الفترة (من/إلى) إجبارية في الاستعلام (validLessonQuery)، فمش شريحة قابلة للشيل — بتتغير من الفلاتر بس.
  const clear=(k:'status'|'teacher_id'|'subscription_id')=>()=>{const q={...query,[k]:''};setDraft(q);onApply(q);};
  const facets=filterFacets([
    {id:'status',label:'الحالة',value:query.status,display:optionLabel(statusOptions,query.status),onRemove:clear('status')},
    ...(own?[]:[{id:'teacher_id',label:'معرف المدرس',value:query.teacher_id,onRemove:clear('teacher_id')}]),
    {id:'subscription_id',label:'معرف الاشتراك',value:query.subscription_id,onRemove:clear('subscription_id')},
  ]);
  const filters = <form noValidate onSubmit={submit}><FilterBar><DateField label="من (القاهرة)" value={draft.from} onChange={v=>update('from',v)}/><DateField label="إلى (غير شامل)" value={draft.to} onChange={v=>update('to',v)}/>
    <FilterSelect label="الحالة" value={draft.status} options={statusOptions} allLabel="كل الحالات" onChange={v=>update('status',v)}/>
    {!own&&<label>معرف المدرس<input dir="ltr" value={draft.teacher_id} onChange={e=>update('teacher_id',e.target.value)}/></label>}<label>معرف الاشتراك<input dir="ltr" value={draft.subscription_id} onChange={e=>update('subscription_id',e.target.value)}/></label><label>حد النتائج<input type="number" min={1} max={LIST_LIMIT_MAX} value={draft.limit} onChange={e=>update('limit',Number(e.target.value))}/></label><button type="submit" className="primary-action">عرض النتائج</button></FilterBar>{invalid&&<ErrorState message="راجع التواريخ والفلاتر."/>}</form>;
  const registered = useToolbar({ filters, facets }, JSON.stringify([draft, query, invalid, labels.lesson_statuses, own]));
  return registered ? null : filters;
}
const rowTitle=(l:Lesson)=>(l.child_name?l.child_name+' · ':'حصة ')+(l.cairo.date?formatDate(l.cairo.date)+' '+clock12Text(l.cairo.start):'مش متاح');
export function LessonList({me,data,labels,onOpen,onMore,moreBusy,moreError}:{me?:Me;data:Limited<Lesson>;labels:LessonLabels;onOpen?:(lesson:Lesson)=>void;onMore?:()=>void;moreBusy?:boolean;moreError?:boolean}){
  const names=useDirectory(me,data.rows.map(l=>l.family_id)),links=data.rows.some(l=>'join_url' in l),
    // قاعدة 4 Dec 2026: عمود فاضي في كل الصفوف بيتشال — عمود «الحصة» بيظهر بس لو فيه حصة ليها رابط فعلًا.
    anyLink=links&&data.rows.some(l=>!!l.join_url);
  const columns: ListColumn<Lesson>[] = [
    // زي أودو (طلب أحمد 7 ديسمبر): الوقت أول عمود، وشاشة الحصص بتطلب الأحدث الأول.
    {key:'time',label:'الوقت',render:l=>!l.client||l.client.tz!=='Africa/Cairo'?<><span className="cell-main"><TimeSide side={l.cairo}/></span><span className="cell-sub"><TimeSide side={l.client}/></span></>:<TimeSide side={l.cairo}/>},
    {key:'lesson',label:'الحصة',render:l=>onOpen?<button type="button" className="link ref-link" data-id={l.id} title={rowTitle(l)} aria-label={"فتح "+rowTitle(l)} onClick={()=>onOpen(l)}>{rowTitle(l)}</button>:<span data-id={l.id}>{rowTitle(l)}</span>},
    {key:'family',label:'الأسرة',render:l=>names.family(l.family_id)?.parent_name?<><span className="cell-main"><bdi>{names.family(l.family_id)!.parent_name}</bdi></span><span className="cell-sub" data-id={l.subscription_id}>اشتراك</span></>:<><span className="cell-main">مش متاح</span><span className="cell-sub" data-id={l.subscription_id}>اشتراك</span></>},
    {key:'teacher',label:'المدرس',render:l=>names.teacher(l.teacher_id)?<bdi>{names.teacher(l.teacher_id)}</bdi>:<span data-id={l.teacher_id}>مدرس مش متاح</span>},
    {key:'duration',label:'الدقائق',render:l=>l.duration_min}, {key:'status',label:'الحالة',render:l=><StatusBadge tone={LESSON_STATUS_TONES[l.status]}>{labelFor(labels.lesson_statuses,l.status)}</StatusBadge>},
    {key:'changed',label:'اللي غيّر الموعد',render:l=>l.changed_by_party?labelFor(labels.changed_by_parties,l.changed_by_party):''},
  ];
  if(anyLink) columns.push({key:'link',label:'الرابط',render:l=>l.join_url?<StartLessonButton lesson={l}/>:''});
  return <>{data.total!==undefined&&data.total>data.rows.length&&<p role="status" className="hint">معروض {ltrIsolate(`${data.rows.length ? '1' : '0'}-${data.rows.length} / ${data.total}`)} حصة بالفلتر الحالي.</p>}{data.limitReached&&onMore&&<p role="status" className="hint">معروض {ltrIsolate(`${data.rows.length ? '1' : '0'}-${data.rows.length}`)} حصة، وفيه حصص أكتر في نفس الفلتر. <button type="button" className="link" disabled={moreBusy} onClick={onMore}>{moreBusy?'جارٍ التحميل…':'عرض المزيد'}</button>{moreError&&<span role="alert"> تعذر تحميل المزيد. جرّب تاني.</span>}</p>}{data.limitReached&&!onMore&&<p role="status" className="hint">تم الوصول لحد النتائج: {data.rows.length ? 'معروض أول ' + data.rows.length + ' صف بس، و' : ''}ممكن فيه صفوف تانية مش ظاهرة. ضيّق الفلاتر أو زوّد حد النتائج.</p>}{!data.rows.length?<EmptyState/>:<ListView label="قائمة الحصص" rows={data.rows} rowKey={l=>l.id} columns={columns} tableLayout="responsive"/>}</>;
}
