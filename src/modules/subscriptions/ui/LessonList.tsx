import { ActionButton, EmptyState, ErrorState, FilterBar, LoadingState, SearchSelect, StatusBadge, DateField, LinkButton, type SearchSelectOption } from '../../../web/ui';
import { useCallback, useState, type FormEvent } from 'react';
import { ListView, type ListColumn } from '../../../web/list/ListView';
import { useToolbar } from '../../../web/shell/ControlPanel';
import { FilterInput, FilterSelect, filterFacets, optionLabel, type FilterOption } from '../../../web/control-panel/FilterControls';
import { labelFor } from '../../../web/labels';
import { clock12Text, formatDate } from '../../../web/format';
import { useDirectory } from '../../../web/directory';
import type { Me } from '../../../web/api';
import { LESSON_STATUS_KEYS, LIST_LIMIT_MAX } from '../keys';
import { defaultSubscriptions, validLessonQuery } from './validation';
import { TimeSide } from './TimeSide';
import { StartLessonButton } from './LessonLink';
import type { Lesson, LessonLabels, LessonQuery, Limited } from './types';
import { LESSON_STATUS_TONES } from '../keys';
import { listSubscriptions, listTeachers } from './client';
export function LessonFilters({me,query,labels,own,onApply}:{me?:Me;query:LessonQuery;labels:LessonLabels;own:boolean;onApply:(q:LessonQuery)=>void}){
  const [draft,setDraft]=useState(query),[invalid,setInvalid]=useState(false);
  function update<K extends keyof LessonQuery>(k:K,v:LessonQuery[K]){setDraft(d=>({...d,[k]:v}));}
  function submit(e:FormEvent){e.preventDefault();if(!validLessonQuery(draft)){setInvalid(true);return;}setInvalid(false);onApply(draft);}
  const statusOptions:FilterOption[]=LESSON_STATUS_KEYS.map(k=>({value:k,label:labelFor(labels.lesson_statuses,k)}));
  // Active applied filters as removable chips; removing one re-applies the rest (server query unchanged).
  // الفترة (من/إلى) إجبارية في الاستعلام (validLessonQuery)، فمش شريحة قابلة للشيل — بتتغير من الفلاتر بس.
  const clear=(k:'status'|'teacher_id'|'subscription_id')=>()=>{const q={...query,[k]:''};setDraft(q);onApply(q);};
  // ٩ ديسمبر ٢٠٢٦ (قرار المالك): البحث بالاسم/الرقم بدل المعرّف الداخلي. المدرس بيتفلتر بالاسم من السيرفر،
  // والاشتراك برقمه `SUB/YYYY/NNNNN` — والتحويل من الرقم للمعرّف بيحصل هنا لأن سيرفر الحصص بيفلتر بالمعرّف.
  const canSearch=!!me;
  const [teacherName,setTeacherName]=useState<string|null>(null),[subscriptionLabel,setSubscriptionLabel]=useState<string|null>(null);
  const loadTeachers=useCallback(async(query:string,signal:AbortSignal)=>{
    const rows=await listTeachers(me!,'true',signal,query||undefined);
    return {options:rows.map(t=>({key:t.id,label:t.name,dir:'auto' as const})),nextCursor:null};
  },[me]);
  const loadSubscriptions=useCallback(async(query:string,signal:AbortSignal)=>{
    const ref=query.trim().toUpperCase();
    if(!/^SUB\/\d{4}\/\d{5}$/.test(ref))return {options:[] as SearchSelectOption[],nextCursor:null};
    const page=await listSubscriptions(me!,{...defaultSubscriptions(),reference:ref,limit:10},signal);
    return {options:page.rows.map(s=>({key:s.id,label:s.reference??'اشتراك من غير رقم',dir:'ltr' as const})),nextCursor:null};
  },[me]);
  const facets=filterFacets([
    {id:'status',label:'الحالة',value:query.status,display:optionLabel(statusOptions,query.status),onRemove:clear('status')},
    ...(own?[]:[{id:'teacher_id',label:'المدرس',value:query.teacher_id,display:teacherName??undefined,onRemove:clear('teacher_id')}]),
    {id:'subscription_id',label:'الاشتراك',value:query.subscription_id,display:subscriptionLabel??undefined,onRemove:clear('subscription_id')},
  ]);
  const filters = <form noValidate onSubmit={submit}><FilterBar><DateField label="من (القاهرة)" value={draft.from} onChange={v=>update('from',v)}/><DateField label="إلى (غير شامل)" value={draft.to} onChange={v=>update('to',v)}/>
    <FilterSelect label="الحالة" value={draft.status} options={statusOptions} allLabel="كل الحالات" onChange={v=>update('status',v)}/>
    {!own&&(canSearch?<SearchSelect label="المدرس" emptyLabel="كل المدرسين" placeholder="اكتب اسم المدرس" value={draft.teacher_id} selectedLabel={teacherName} onChange={v=>{update('teacher_id',v);setTeacherName(null);}} load={loadTeachers}/>:<FilterInput label="معرف المدرس" dir="ltr" value={draft.teacher_id} onChange={v=>update('teacher_id',v)}/>)}
    {canSearch?<SearchSelect label="الاشتراك" emptyLabel="كل الاشتراكات" placeholder="اكتب رقم الاشتراك SUB/2026/00001" value={draft.subscription_id} selectedLabel={subscriptionLabel} onChange={v=>{update('subscription_id',v);setSubscriptionLabel(null);}} load={loadSubscriptions}/>:<FilterInput label="معرف الاشتراك" dir="ltr" value={draft.subscription_id} onChange={v=>update('subscription_id',v)}/>}<FilterInput label="حد النتائج" type="number" inputMode="numeric" min={1} max={LIST_LIMIT_MAX} value={draft.limit} onChange={v=>update('limit',Number(v))}/><ActionButton shape="legacy" reasonVisible={false} type="submit" className="primary-action" label={<>عرض النتائج</>} /></FilterBar>{invalid&&<ErrorState message="راجع التواريخ والفلاتر."/>}</form>;
  const registered = useToolbar({ filters, facets }, JSON.stringify([draft, query, invalid, labels.lesson_statuses, own]));
  return registered ? null : filters;
}
const rowTitle=(l:Lesson)=>(l.child_name?l.child_name+' · ':'حصة ')+(l.cairo.date?formatDate(l.cairo.date)+' '+clock12Text(l.cairo.start):'مش متاح');
export function LessonList({me,data,labels,onOpen,onMore}:{me?:Me;data:Limited<Lesson>;labels:LessonLabels;onOpen?:(lesson:Lesson)=>void;onMore?:()=>void}){
  const names=useDirectory(me,data.rows.map(l=>l.family_id)),links=data.rows.some(l=>'join_url' in l),
    // قاعدة 4 Dec 2026: عمود فاضي في كل الصفوف بيتشال — عمود «الحصة» بيظهر بس لو فيه حصة ليها رابط فعلًا.
    anyLink=links&&data.rows.some(l=>!!l.join_url);
  const columns: ListColumn<Lesson>[] = [
    // زي أودو (طلب أحمد 7 ديسمبر): الوقت أول عمود، وشاشة الحصص بتطلب الأحدث الأول.
    {key:'time',label:'الوقت',render:l=>!l.client||l.client.tz!=='Africa/Cairo'?<><span className="cell-main"><TimeSide side={l.cairo}/></span><span className="cell-sub"><TimeSide side={l.client}/></span></>:<TimeSide side={l.cairo}/>},
    {key:'lesson',label:'الحصة',render:l=>onOpen?<LinkButton type="button" className="ref-link" data-id={l.id} title={rowTitle(l)} aria-label={"فتح "+rowTitle(l)} onClick={()=>onOpen(l)}>{rowTitle(l)}</LinkButton>:<span data-id={l.id}>{rowTitle(l)}</span>},
    // ٩ ديسمبر ٢٠٢٦: نفس عيب قايمة الاشتراكات — «مش متاح» كانت بتظهر والأسماء لسه بتحمّل.
    {key:'family',label:'الأسرة',render:l=>names.family(l.family_id)?.parent_name?<><span className="cell-main"><bdi>{names.family(l.family_id)!.parent_name}</bdi></span><span className="cell-sub" data-id={l.subscription_id}>اشتراك</span></>:<><span className="cell-main">{names.familiesReady?'مش متاح':<LoadingState variant="text" as="span" className="muted"/>}</span><span className="cell-sub" data-id={l.subscription_id}>اشتراك</span></>},
    {key:'teacher',label:'المدرس',render:l=>names.teacher(l.teacher_id)?<bdi>{names.teacher(l.teacher_id)}</bdi>:names.teachersReady?<span data-id={l.teacher_id}>مدرس مش متاح</span>:<LoadingState variant="text" as="span" className="muted"/>},
    {key:'duration',label:'الدقائق',render:l=>l.duration_min}, {key:'status',label:'الحالة',render:l=><StatusBadge tone={LESSON_STATUS_TONES[l.status]}>{labelFor(labels.lesson_statuses,l.status)}</StatusBadge>},
    {key:'changed',label:'اللي غيّر الموعد',render:l=>l.changed_by_party?labelFor(labels.changed_by_parties,l.changed_by_party):''},
  ];
  if(anyLink) columns.push({key:'link',label:'الرابط',render:l=>l.join_url?<StartLessonButton lesson={l}/>:'',renderText:l=>l.join_url?'الرابط متاح':'غير متاح'});
  const noMore=data.limitReached&&!onMore?`تم الوصول لحد النتائج: ${data.rows.length?'معروض أول '+data.rows.length+' صف بس، و':''}ممكن فيه صفوف تانية مش ظاهرة. ضيّق الفلاتر أو زوّد حد النتائج.`:undefined;
  return <>{noMore&&<p role="status" className="hint">{noMore}</p>}{!data.rows.length?<EmptyState/>:<ListView label="قائمة الحصص" primaryColumns={['time','lesson','status']} rows={data.rows} rowKey={l=>l.id} columns={columns} tableLayout="responsive"/>}</>;
}
