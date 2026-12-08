import { Panel } from '../../../web/ui/Panel';
import { useEffect, useState, type FormEvent } from 'react';
import type { Me } from '../../../web/api';
import { useResource } from '../../../web/useResource';
import { ErrorState, LoadingState, EmptyState, DateField, LabelSelect } from '../../../web/ui/components';
import { ActionButton, LOCAL_ACTION } from '../../../web/ui/actions';
import { localDate, CAIRO_TZ } from '../../../shared/time';
import { getTeacherProfile, teacherBookable, TEACHER_NO_ACCOUNT_REASON, type Teacher } from '../../teachers/ui/client';
import { TRIAL_MIN_MINUTES, TRIAL_MAX_MINUTES, SLOTS_DEFAULT_DAYS, SLOTS_MAX_DAYS } from '../keys';
import { bookingFamily, getSlots, type BookingFamily, type Selection, type SlotQuery, type Trial } from './client';
import { familyOpen, placement, slotKey, validSlotQuery } from './validation';
import { FamilyChildPicker } from './FamilyChildPicker';
import { TrialSlots } from './TrialSlots';
import { TextField } from '../../../web/form';

export function BookingForm({me,teachers,old,knownFamily,busy,refreshToken,onSave,onCancel}:{me:Me;teachers:readonly Teacher[];old?:Trial;knownFamily:BookingFamily|null;busy:boolean;refreshToken:number;onSave:(family:BookingFamily|null,childId:string,selection:Selection,teacher:Teacher)=>void;onCancel:()=>void}){
  const [familyId,setFamilyId]=useState(''),[childId,setChildId]=useState(''),[teacherId,setTeacherId]=useState(old?.teacher_id??''),[duration,setDuration]=useState(old?String(old.duration_min):''),[from,setFrom]=useState(''),[days,setDays]=useState(String(SLOTS_DEFAULT_DAYS)),[query,setQuery]=useState<SlotQuery|null>(null),[start,setStart]=useState(''),[invalid,setInvalid]=useState(false),[revision,setRevision]=useState(0);
  const familyRead=useResource(!old&&familyId?'booking-family:'+familyId:null,s=>bookingFamily(me,familyId,s)),teacherRead=useResource(teacherId?'booking-teacher:'+teacherId:null,s=>getTeacherProfile(me,teacherId,s));
  const family=old?knownFamily:familyRead.resource.status==='ready'?familyRead.resource.data:null;
  const teacher=teacherRead.resource.status==='ready'?teacherRead.resource.data.teacher:null,zone=teacherRead.resource.status==='ready'?teacherRead.resource.data.availability[0]?.tz??CAIRO_TZ:null;
  const chosenFrom=from||(zone?localDate(new Date(),zone):'');
  const {resource,reload}=useResource(query?slotKey(query)+':'+revision:null,s=>getSlots(me,query!,null,family,s));
  function clearSlots(){setQuery(null);setStart('');setInvalid(false);}
  useEffect(()=>{setStart('');setRevision(r=>r+1);},[refreshToken]);
  const canSearch=!!teacher&&teacher.active&&!!teacher.user_id&&(!!old||!!family&&familyOpen(family)&&!!childId&&family.children.some(c=>c.id===childId));
  // سبب التعطيل بيتقال بالاسم بدل ما الأزرار تبان ميتة (عيب ميوس 7 ديسمبر: الزرارين مقفولين ومفيش سبب ظاهر).
  const need=[
    !teacherId?'اختار المدرس':null,
    teacherId&&!teacher?'بيحمّل بيانات المدرس…':null,
    teacher&&!teacherBookable(teacher)?'المدرس ده من غير حساب دخول':null,
    !old&&!family?'اختار الأسرة':null,
    !old&&family&&familyOpen(family)&&!childId?'اختار الطفل':null,
    duration===''?'اكتب مدة التجربة بالدقايق':null,
  ].filter((x):x is string=>!!x);
  function search(e?:FormEvent){e?.preventDefault();if(busy||!canSearch)return;
    const q:SlotQuery={teacher_id:teacherId,from:chosenFrom,days:Number(days),duration_min:Number(duration),...(family&&familyOpen(family)?{family_id:family.id}:old?.client?{client_tz:old.client.tz}:{})};
    if(duration===''||!validSlotQuery(q)){setInvalid(true);clearSelection();return;}
    setInvalid(false);setStart('');setQuery(q);setRevision(r=>r+1);reload();
  }
  function clearSelection(){setQuery(null);setStart('');}
  const selection=query&&resource.status==='ready'&&start&&query.family_id===(family&&familyOpen(family)?family.id:undefined)?{query,result:resource.data,starts_at:start}:null;
  const ready=!!selection&&!!placement(selection,new Date())&&canSearch;
  function save(){if(busy||!ready||!selection||!teacher)return;onSave(family,old?.child_id??childId,selection,teacher);}
  const active=teachers.filter(t=>t.active);
  const eligible=active.filter(teacherBookable);
  return <Panel className="trial-form"><h3>{old?'إعادة حجز تجربة':'حجز تجربة جديدة'}</h3>
    {old?<p className="hint">إعادة الحجز للطفل نفسه فقط. التجربة الأصلية المحجوزة تبقى مؤجلة، وعدم الحضور يفضل مسجل. المدة والمدرس الحاليين ظاهرين وقابلين للتغيير.</p>:<><FamilyChildPicker me={me} familyId={familyId} childId={childId} family={family} busy={busy} onFamily={id=>{setFamilyId(id);setChildId('');clearSlots();}} onChild={id=>{setChildId(id);clearSlots();}}/>{familyRead.resource.status==='loading'&&<LoadingState/>}{familyRead.resource.status==='error'&&<ErrorState code={familyRead.resource.code} read network={familyRead.resource.network} retry={familyRead.reload}/>}</>}
    <form noValidate className="trial-form" onSubmit={search}><fieldset disabled={busy}><LabelSelect label="المدرس" required value={teacherId} emptyLabel="اختار المدرس" onChange={v=>{setTeacherId(v);setFrom('');clearSlots();}} options={[...(old&&teacherId===old.teacher_id&&!eligible.some(t=>t.id===teacherId)?[{key:teacherId,label:'المدرس الحالي (ممكن مايكونش متاح)'}]:[]),...active.map(t=>({key:t.id,label:teacherBookable(t)?t.name:t.name+' — '+TEACHER_NO_ACCOUNT_REASON,disabled:!teacherBookable(t),reason:teacherBookable(t)?null:TEACHER_NO_ACCOUNT_REASON,dir:'auto' as const}))]} />
      {teacherRead.resource.status==='loading'&&<LoadingState/>}{teacherRead.resource.status==='error'&&<ErrorState code={teacherRead.resource.code} read network={teacherRead.resource.network} retry={teacherRead.reload}/>}
      {teacher&&!teacher.active&&<EmptyState message="المدرس الحالي مش نشط."/>}
      <TextField label="مدة التجربة بالدقائق" type="number" min={TRIAL_MIN_MINUTES} max={TRIAL_MAX_MINUTES} step={1} required value={duration} onChange={v=>{setDuration(v);clearSlots();}} />
      <DateField label="من تاريخ أوقات التدريس المتاحة" value={chosenFrom} onChange={v=>{setFrom(v);clearSlots();}} /><p className="hint">بداية البحث حسب منطقة إتاحة المدرس: <span dir="ltr">{zone??'مش محدد'}</span></p>
      <TextField label="عدد أيام البحث" type="number" required min={1} max={SLOTS_MAX_DAYS} value={days} onChange={v=>{setDays(v);clearSlots();}} />
      <ActionButton action={{visible:true,allowed:!(!canSearch||duration===''),reason:need.join(' · ')}} label="عرض المواعيد الفاضية" onClick={()=>search()} />
    </fieldset></form>
    {invalid&&<ErrorState message="راجع المدرس والمدة وتاريخ البحث."/>}{resource.status==='loading'&&<LoadingState/>}{resource.status==='error'&&<ErrorState message={resource.message} retry={()=>{setStart('');setRevision(r=>r+1);reload();}}/>}
    {resource.status==='ready'&&query&&<TrialSlots key={slotKey(query)+':'+revision} result={resource.data} duration={query.duration_min} selected={start} busy={busy} onSelect={setStart}/>}
        <div className="screen-actions"><ActionButton action={{visible:true,allowed:!(busy||!ready),reason:!selection?'اختار فترة من المواعيد الأول':'الفترة المختارة مش صالحة، اختار فترة تانية'}} tone="primary" label={old?'تأكيد إعادة الحجز':'تأكيد الحجز'} onClick={save} /><ActionButton action={LOCAL_ACTION} tone="utility" label="رجوع" onClick={onCancel} /></div>
  </Panel>;
}
