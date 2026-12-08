import { Panel } from '../../../web/ui/Panel';
import { ActionButton } from '../../../web/ui/actions/ActionButton';
import { useState, type FormEvent } from 'react';
import { useResource } from '../../../web/useResource';
import { EmptyState, ErrorState, LoadingState } from '../../../web/ui/components';
import { DateField } from '../../../web/ui/components';
import { FilterInput } from '../../../web/control-panel/FilterControls';
import type { Me } from '../../../web/api';
import { ListView } from '../../../web/list/ListView';
import { TimeRange } from '../../../web/schedule/TimeRange';
import { isIanaZone, isIsoDate, localDate } from '../../../shared/time';
import { DEFAULT_AVAILABILITY_TZ, OCCURRENCES_DEFAULT_DAYS, OCCURRENCES_MAX_DAYS } from '../keys';
import { getOccurrences, inTeacherScope, type Profile } from './client';

export function AvailabilityPreview({me,profile}:{me:Me;profile:Profile}){
  const [from,setFrom]=useState(()=>localDate(new Date(),profile.availability[0]?.tz??DEFAULT_AVAILABILITY_TZ)),[days,setDays]=useState(String(OCCURRENCES_DEFAULT_DAYS)),[tz,setTz]=useState(''),[query,setQuery]=useState<{from:string;days:number;tz:string}|null>(null),[invalid,setInvalid]=useState(false);
  const {resource,reload}=useResource(query&&inTeacherScope(me,profile.teacher)?JSON.stringify(query):null,s=>getOccurrences(me,profile.teacher,query!.from,query!.days,query!.tz,s));
  function submit(e:FormEvent){e.preventDefault();const n=Number(days);if(!isIsoDate(from)||!Number.isInteger(n)||n<1||n>OCCURRENCES_MAX_DAYS||(tz&&!isIanaZone(tz))){setInvalid(true);return;}setInvalid(false);setQuery({from,days:n,tz});reload();}
  return <Panel ><h3>معاينة أوقات التدريس المتاحة الفعلية</h3><p className="hint">التواريخ حسب توقيت المدرس. أوقات التدريس المتاحة مش المواعيد الفاضية للحجز. مدة العرض 7 أيام افتراضيًا من النظام.</p>
    {!profile.teacher.active?<EmptyState message="المدرس مش نشط، ومفيش مواعيد إتاحة فعلية."/>:<><form noValidate className="screen-filters" onSubmit={submit}><DateField label="من تاريخ" required value={from} onChange={v=>{setFrom(v);setQuery(null);}}/><FilterInput label="عدد الأيام" type="number" inputMode="numeric" min={1} max={OCCURRENCES_MAX_DAYS} required value={days} onChange={v=>{setDays(v);setQuery(null);}}/><FilterInput label="توقيت الأسرة (اختياري)" dir="ltr" maxLength={64} placeholder="America/New_York" value={tz} onChange={v=>{setTz(v);setQuery(null);}}/><ActionButton shape="legacy" reasonVisible={false} className="primary-action" type="submit" label={<>عرض أوقات التدريس المتاحة</>} /></form>
    {invalid&&<ErrorState message="راجع التاريخ وعدد الأيام والمنطقة الزمنية."/>}{resource.status==='loading'&&<LoadingState/>}{resource.status==='error'&&<ErrorState message={resource.message} retry={reload}/>}
    {resource.status==='ready'&&<ListView label="أوقات التدريس المتاحة الفعلية" rows={resource.data} rowKey={slot=>slot.starts_at+':'+slot.ends_at} tableLayout="responsive" empty={<EmptyState message="مفيش إتاحة في الفترة المحددة."/>} columns={[
      { key: 'teacher', label: 'توقيت المدرس', render: slot => <><TimeRange side={slot.teacher}/> ({slot.teacher.tz})</> },
      { key: 'cairo', label: 'توقيت القاهرة', render: slot => <TimeRange side={slot.cairo}/> },
      { key: 'client', label: 'توقيت الأسرة', render: slot => slot.client ? <><TimeRange side={slot.client}/> ({slot.client.tz})</> : 'غير محدد' },
    ]}/>}</>}
  </Panel>;
}
