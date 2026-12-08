import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useState } from 'react';
import { EmptyState, ErrorState, FilterBar, StatusBadge } from '../../../web/ui/components';
import { FilterSelect } from '../../../web/control-panel/FilterControls';
import { FilterInput } from '../../../web/control-panel/FilterControls';
import { ListView, type ListColumn } from '../../../web/list/ListView';
import { formatInstant } from '../../../web/format';
import { CONFLICT_STATUSES, validConflictQuery } from './validation';
import { TimeSide } from './TimeSide';
import type { ConflictQuery, ConflictResolution, ConflictStatus, LessonConflict, Limited } from './types';
import { LinkButton } from '../../../web/ui/actions';
// TODO(owner): no server label catalog for these keys yet; confirm display labels.
export const conflictStatuses:Record<ConflictStatus,string>={open:'مفتوح',resolved:'اتحل',cancelled:'اتلغى'};
// مقياس 7 ديسمبر: مفتوح محتاج انتباه · اتحل خلص · اتلغى ملغي.
export const conflictTones:Record<ConflictStatus,'warning'|'success'|'danger'|'neutral'|'info'>={open:'warning',resolved:'success',cancelled:'danger'};
export const conflictReasons:Record<LessonConflict['reason_key'],string>={teacher_busy:'المدرس مشغول',child_busy:'الطفل مشغول',both_busy:'المدرس والطفل مشغولين',teacher_unavailable:'خارج إتاحة المدرس'};
export const conflictResolutions:Record<ConflictResolution,string>={makeup:'تعويض',regenerated:'إعادة توليد',dismissed:'تجاهل',subscription_closed:'الاشتراك اتقفل',family_anonymized:'إخفاء هوية الأسرة'};
export function ConflictFilters({query,onApply}:{query:ConflictQuery;onApply:(q:ConflictQuery)=>void}){
  const [draft,setDraft]=useState(query),[invalid,setInvalid]=useState(false);
  return <form noValidate onSubmit={e=>{e.preventDefault();if(!validConflictQuery(draft)){setInvalid(true);return;}setInvalid(false);onApply(draft);}}><FilterBar>
    <FilterSelect label="الحالة" value={draft.status} onChange={v=>setDraft(d=>({...d,status:v as ConflictStatus}))} options={CONFLICT_STATUSES.map(k=>({ value:k, label:conflictStatuses[k] }))} />
    <FilterInput label="معرف الاشتراك" dir="ltr" value={draft.subscription_id} onChange={v=>setDraft(d=>({...d,subscription_id:v}))}/><ActionButton shape="legacy" reasonVisible={false} type="submit" className="primary-action" label={<>عرض التضاربات</>} />
  </FilterBar>{invalid&&<ErrorState message="راجع الفلاتر."/>}</form>;
}
export function ConflictList({data,onOpen}:{data:Limited<LessonConflict>;onOpen:(c:LessonConflict)=>void}){
  const columns: ListColumn<LessonConflict>[] = [
    {key:'conflict',label:'التضارب',dir:'ltr',render:c=><LinkButton type="button" onClick={()=>onOpen(c)}>{c.id}</LinkButton>},
    {key:'subscription',label:'الاشتراك',dir:'ltr',render:c=><span className="named-id" title={c.subscription_id}>{c.subscription_id}</span>}, {key:'teacher',label:'المدرس',dir:'ltr',render:c=><span className="named-id" title={c.teacher_id}>{c.teacher_id}</span>},
    {key:'time',label:'الموعد الأصلي (القاهرة)',render:c=><TimeSide side={c.cairo}/>}, {key:'duration',label:'الدقائق',render:c=>c.duration_min}, {key:'reason',label:'السبب',render:c=>conflictReasons[c.reason_key]},
    {key:'status',label:'الحالة',render:c=><StatusBadge tone={conflictTones[c.status]}>{conflictStatuses[c.status]}</StatusBadge>}, {key:'resolution',label:'الحل',render:c=>c.resolution_key?conflictResolutions[c.resolution_key]:'لسه ما اتحلتش'},
    {key:'resolved',label:'تاريخ الحل',render:c=>formatInstant(c.resolved_at,undefined,'لسه ما اتحلتش')}, {key:'result',label:'الحصة الناتجة',dir:'ltr',render:c=>c.resolved_lesson_id??(c.resolved_at?'لم تُنشأ حصة بديلة':'لسه ما اتحلتش')},
  ];
  return <>{data.limitReached&&<p role="status" className="hint">تم الوصول لحد النتائج، النتائج ممكن تكون غير كاملة.</p>}{!data.rows.length?<EmptyState/>:<ListView label="تضاربات الحصص" rows={data.rows} rowKey={c=>c.id} columns={columns} tableLayout="plain"/>}</>;
}
