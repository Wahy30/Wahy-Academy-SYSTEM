import { useEffect, useState, type FormEvent } from 'react';
import type { Me } from '../../../web/api';
import { ActionButton, ErrorState, LabelSelect, SearchSelect, LoadingState, LinkButton, Panel, useConfirm, SectionTitle } from '../../../web/ui';
import { CheckField, TextField } from '../../../web/form';
import { FormSection } from '../../../web/ui';
import { useResource } from '../../../web/useResource';
import { canLoadTeacherUsers, teacherUsers, type TeacherLabels, type Teacher, type Staff } from './client';
import { teacherBody, teacherDraft, teacherMissing, TEACHER_FIELD_LABELS, TEACHER_FIELD_MESSAGES, type TeacherDraft } from './validation';
export function TeacherForm({me,labels,original,busy,onSave,onCancel,onDirtyChange}:{me:Me;labels:TeacherLabels;original?:Teacher;busy:boolean;onSave:(draft:TeacherDraft,staff:readonly Staff[])=>void;onCancel:()=>void;onDirtyChange?:(dirty:boolean)=>void}){
  const [draft,setDraft]=useState(()=>teacherDraft(original)),[invalid,setInvalid]=useState(false);
  // 8 ديسمبر 2026: الفورم بيقول للشاشة لو فيه تعديل مش محفوظ، عشان الرجوع يسأل قبل ما يضيّعه.
  useEffect(()=>{onDirtyChange?.(JSON.stringify(draft)!==JSON.stringify(teacherDraft(original)));},[draft,original,onDirtyChange]);
  const {ask,node:confirmNode}=useConfirm();
  // B8-16: الزرار شغال دايمًا؛ بعد الضغط بنطلع اللي ناقص بس، ونروح لأول خانة ناقصة.
  const missing=teacherMissing(draft),fieldMessage=(k:'name'|'gender'|'max_weekly_minutes')=>invalid&&missing.includes(k)?TEACHER_FIELD_MESSAGES[k]:undefined;
  const canLink=canLoadTeacherUsers(me),{resource,reload}=useResource(canLink?'teacher-users':null,s=>teacherUsers(me,s)),staff=resource.status==='ready'?resource.data:[];
  const update=<K extends keyof TeacherDraft,>(k:K,v:TeacherDraft[K])=>setDraft(d=>({...d,[k]:v}));
  const toggle=(k:'subjects'|'languages',v:string)=>update(k,draft[k].includes(v)?draft[k].filter(x=>x!==v):[...draft[k],v]);
  async function submit(e:FormEvent){e.preventDefault();if(busy)return;if(missing.length){setInvalid(true);document.getElementById('teacher-'+missing[0])?.focus();return;}if(!teacherBody(draft,original,staff,canLink)){setInvalid(true);return;}if(original&&original.user_id!==null&&draft.user_id!==original.user_id&&!(await ask({title:draft.user_id===null?(canLink?'هتفك ربط حساب المستخدم عن ملف المدرس. تقدر تربطه تاني بعدين. تكمّل؟':'هتفك ربط حساب المستخدم عن ملف المدرس. اللي يقدر يربطه تاني هو المالك بس. تكمّل؟'):'هتغيّر الحساب المرتبط بملف المدرس. تكمّل؟',confirmLabel:'تكملة'})))return;if(original&&draft.active!==original.active&&!(await ask({title:'تأكيد تغيير حالة نشاط الملف؟',confirmLabel:'تأكيد'})))return;onSave(draft,staff);}
  return <Panel as="form" variant="card" className="coordination-form" onSubmit={e=>void submit(e)} noValidate><SectionTitle>{original?'تعديل ملف المدرس':'مدرس جديد'}</SectionTitle>{confirmNode}
    {invalid&&<ErrorState message={missing.length?'فيه خانات لازم تتملى قبل الحفظ: '+missing.map(k=>TEACHER_FIELD_LABELS[k]).join('، ')+'.':'فيه بيانات مش مقبولة. راجع الخانات وجرّب تاني.'}/>}
    <FormSection disabled={busy}><TextField label="اسم المدرس" id="teacher-name" required maxLength={120} invalid={!!fieldMessage('name')} error={fieldMessage('name')} value={draft.name} onChange={v=>update('name',v)}/>
    <LabelSelect id="teacher-gender" label="النوع" required value={draft.gender} options={labels.teacher_genders} message={fieldMessage('gender')} onChange={v=>update('gender',v)}/>
    <FormSection legend="المواد">{labels.teacher_subjects.map(l=><CheckField key={l.key} ariaLabel={l.label} label={l.label} checked={draft.subjects.includes(l.key)} onChange={()=>toggle('subjects',l.key)}/>)}</FormSection>
    <FormSection legend="لغات التدريس">{labels.teacher_languages.map(l=><CheckField key={l.key} ariaLabel={l.label} label={l.label} checked={draft.languages.includes(l.key)} onChange={()=>toggle('languages',l.key)}/>)}</FormSection>
    <TextField label="الحد الأسبوعي بالدقائق" id="teacher-max_weekly_minutes" type="number" required min={1} max={10080} step={1} invalid={!!fieldMessage('max_weekly_minutes')} error={fieldMessage('max_weekly_minutes')} value={draft.max_weekly_minutes} onChange={v=>update('max_weekly_minutes',v)}/>
    <CheckField ariaLabel="نشط" label="نشط" checked={draft.active} onChange={v=>update('active',v)}/>
    {original&&original.active!==draft.active&&<p className="hint">{draft.active?'التفعيل بيرفع تعليق الحساب المرتبط بس، لو فيه. الجلسات القديمة المعلقة مش بترجع.':'الإيقاف العادي ممكن يترفض لو فيه حجوزات. استخدم تعليق الطوارئ للضرورة بس.'}</p>}
    {canLink&&<>{resource.status==='loading'&&<LoadingState/>}{resource.status==='error'&&<ErrorState message={resource.message} retry={reload}/>}<SearchSelect label="حساب المدرس" value={draft.user_id??''} disabled={resource.status!=='ready'} emptyLabel="بدون حساب" options={[...(original?.user_id&&!staff.some(u=>u.id===original.user_id)?[{key:original.user_id,label:'الحساب المرتبط حاليًا'}]:[]),...staff.map(u=>({key:u.id,label:u.name}))]} onChange={v=>update('user_id',v||null)} /></>}
    {!canLink&&<p className="hint">اختيار حساب جديد للمالك فقط. {original?.user_id?'الملف مرتبط بحساب.':'الملف غير مرتبط بحساب.'}</p>}
    {original?.user_id&&draft.user_id===null&&<p className="hint">لو فيه حجوزات على المدرس، الحفظ هيترفض وهتلاقي السبب هنا.</p>}
    {!canLink&&original?.user_id&&draft.user_id!==null&&<LinkButton type="button" onClick={()=>update('user_id',null)}>فك ربط الحساب</LinkButton>}
    {!canLink&&original?.user_id&&draft.user_id===null&&<LinkButton type="button" onClick={()=>update('user_id',original.user_id)}>إبقاء الربط</LinkButton>}
    </FormSection><div className="screen-actions"><ActionButton type="submit" shape="legacy" className="primary-action" disabled={busy} label="حفظ" /><LinkButton type="button" disabled={busy} onClick={onCancel}>رجوع</LinkButton></div></Panel>;
}
