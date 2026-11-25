import { useState, type FormEvent } from 'react';
import { DataTable, EmptyState, ErrorState, FilterBar, StatusBadge } from '../../../web/components';
import { labelFor } from '../../../web/labels';
import { LESSON_STATUS_KEYS, LIST_LIMIT_MAX } from '../keys';
import { validLessonQuery } from './validation';
import { TimeSide } from './TimeSide';
import type { Lesson, LessonLabels, LessonQuery, Limited } from './types';
export function LessonFilters({query,labels,own,onApply}:{query:LessonQuery;labels:LessonLabels;own:boolean;onApply:(q:LessonQuery)=>void}){
  const [draft,setDraft]=useState(query),[invalid,setInvalid]=useState(false);
  function update<K extends keyof LessonQuery>(k:K,v:LessonQuery[K]){setDraft(d=>({...d,[k]:v}));}
  function submit(e:FormEvent){e.preventDefault();if(!validLessonQuery(draft)){setInvalid(true);return;}setInvalid(false);onApply(draft);}
  return <form onSubmit={submit}><FilterBar><label>من (القاهرة)<input type="date" value={draft.from} onChange={e=>update('from',e.target.value)}/></label><label>إلى (غير شامل)<input type="date" value={draft.to} onChange={e=>update('to',e.target.value)}/></label>
    <label>الحالة<select value={draft.status} onChange={e=>update('status',e.target.value)}><option value="">كل الحالات</option>{LESSON_STATUS_KEYS.map(k=><option key={k} value={k}>{labelFor(labels.lesson_statuses,k)}</option>)}</select></label>
    {!own&&<label>معرف المدرس<input dir="ltr" value={draft.teacher_id} onChange={e=>update('teacher_id',e.target.value)}/></label>}<label>معرف الاشتراك<input dir="ltr" value={draft.subscription_id} onChange={e=>update('subscription_id',e.target.value)}/></label><label>حد النتائج<input type="number" min={1} max={LIST_LIMIT_MAX} value={draft.limit} onChange={e=>update('limit',Number(e.target.value))}/></label><button type="submit" className="primary-action">عرض النتائج</button></FilterBar>{invalid&&<ErrorState message="راجع التواريخ والفلاتر."/>}</form>;
}
export function LessonList({data,labels,onOpen}:{data:Limited<Lesson>;labels:LessonLabels;onOpen?:(lesson:Lesson)=>void}){
  return <>{data.limitReached&&<p role="status" className="hint">تم الوصول لحد النتائج، النتائج ممكن تكون غير كاملة.</p>}{!data.rows.length?<EmptyState/>:<DataTable label="قائمة الحصص"><thead><tr><th>الحصة</th><th>الاشتراك</th><th>المدرس</th><th>القاهرة</th><th>العميل</th><th>الدقائق</th><th>الحالة</th><th>طرف التغيير</th></tr></thead><tbody>{data.rows.map(l=><tr key={l.id}><td dir="ltr">{onOpen?<button type="button" className="link" onClick={()=>onOpen(l)}>{l.id}</button>:l.id}</td><td dir="ltr">{l.subscription_id}</td><td dir="ltr">{l.teacher_id}</td><td><TimeSide side={l.cairo}/></td><td><TimeSide side={l.client}/></td><td>{l.duration_min}</td><td><StatusBadge>{labelFor(labels.lesson_statuses,l.status)}</StatusBadge></td><td>{l.changed_by_party?labelFor(labels.changed_by_parties,l.changed_by_party):'—'}</td></tr>)}</tbody></DataTable>}</>;
}
