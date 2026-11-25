import { useState, type FormEvent } from 'react';
import type { Me } from '../../../web/api';
import { DataTable, EmptyState, ErrorState, FilterBar, StatusBadge } from '../../../web/components';
import { formatDate } from '../../../web/format';
import { labelFor } from '../../../web/labels';
import { LIST_LIMIT_MAX, SUBSCRIPTION_STATUS_KEYS } from '../keys';
import { MoneyDisplay } from './MoneyDisplay';
import { seeMoney } from './client';
import { validSubscriptionQuery } from './validation';
import type { Limited, Subscription, SubscriptionLabels, SubscriptionQuery } from './types';
export function SubscriptionFilters({query,labels,onApply}:{query:SubscriptionQuery;labels:SubscriptionLabels;onApply:(q:SubscriptionQuery)=>void}){
  const [draft,setDraft]=useState(query),[invalid,setInvalid]=useState(false);
  function update<K extends keyof SubscriptionQuery>(k:K,v:SubscriptionQuery[K]){setDraft(d=>({...d,[k]:v}));}
  function submit(e:FormEvent){e.preventDefault();if(!validSubscriptionQuery(draft)){setInvalid(true);return;}setInvalid(false);onApply(draft);}
  return <form onSubmit={submit}><FilterBar><label>الحالة<select value={draft.status} onChange={e=>update('status',e.target.value)}><option value="">كل الحالات</option>{SUBSCRIPTION_STATUS_KEYS.map(k=><option key={k} value={k}>{labelFor(labels.subscription_statuses,k)}</option>)}</select></label>
    <label>حجز المكان<select value={draft.pause_reservation_state} onChange={e=>update('pause_reservation_state',e.target.value)}><option value="">الكل</option><option value="held">محجوز</option><option value="released">اتحرر</option></select></label>
    {(['teacher_id','child_id','family_id'] as const).map((k,i)=><label key={k}>{['معرف المدرس','معرف الطفل','معرف الأسرة'][i]}<input dir="ltr" value={draft[k]} onChange={e=>update(k,e.target.value)}/></label>)}
    <label>حد النتائج<input type="number" min={1} max={LIST_LIMIT_MAX} value={draft.limit} onChange={e=>update('limit',Number(e.target.value))}/></label><button type="submit" className="primary-action">عرض النتائج</button></FilterBar>{invalid&&<ErrorState message="راجع الفلاتر وحد النتائج."/>}</form>;
}
export function SubscriptionList({me,data,labels,onOpen}:{me:Me;data:Limited<Subscription>;labels:SubscriptionLabels;onOpen:(id:string)=>void}){
  return <>{data.limitReached&&<p role="status" className="hint">تم الوصول لحد النتائج، النتائج ممكن تكون غير كاملة.</p>}{!data.rows.length?<EmptyState/>:<DataTable label="قائمة الاشتراكات"><thead><tr><th>الاشتراك</th><th>الطفل</th><th>المدرس</th><th>الباقة</th><th>الحالة</th><th>البداية</th><th>النهاية</th>{seeMoney(me)&&<th>المبلغ المتفق عليه</th>}</tr></thead><tbody>{data.rows.map(s=><tr key={s.id}><td><button type="button" className="link" onClick={()=>onOpen(s.id)}>{s.id}</button></td><td dir="ltr">{s.child_id}</td><td dir="ltr">{s.teacher_id}</td><td>{s.package?labelFor(labels.packages,s.package.key):'غير متاح'}</td><td><StatusBadge>{labelFor(labels.subscription_statuses,s.status)}</StatusBadge></td><td>{formatDate(s.start_date)}</td><td>{formatDate(s.end_date)}</td>{seeMoney(me)&&<td><MoneyDisplay me={me} amount={s.agreed_amount} currency={s.currency}/></td>}</tr>)}</tbody></DataTable>}</>;
}
