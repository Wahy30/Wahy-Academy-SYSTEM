import { useState } from 'react';
import type { Me } from '../../../web/api';
import { ActionButton, ErrorState, LabelSelect, SearchSelect, LoadingState, LinkButton, Panel, useConfirm, SectionTitle } from '../../../web/ui';
import { CheckField, FormErrorSummary, TextField, useRecordForm, type RecordSaveResult } from '../../../web/form';
import { FormSection } from '../../../web/ui';
import { useResource } from '../../../web/useResource';
import { canLoadTeacherUsers, teacherUsers, type TeacherLabels, type Teacher, type Staff } from './client';
import { teacherBody, teacherDraft, teacherFields, type TeacherDraft } from './validation';
export function TeacherForm({me,labels,original:loadedOriginal,busy,onSave,onCancel,onDirtyChange,controlPanel=false,saveBlocked=false}:{me:Me;labels:TeacherLabels;original?:Teacher;busy:boolean;onSave:(draft:TeacherDraft,staff:readonly Staff[],original?:Teacher)=>RecordSaveResult|Promise<RecordSaveResult>;onCancel:()=>void;onDirtyChange?:(dirty:boolean)=>void;controlPanel?:boolean;saveBlocked?:boolean}){
  // Keep the original version used to construct this draft, even during SWR.
  const [original]=useState(()=>loadedOriginal);
  const [rejected,setRejected]=useState(false);
  const {ask,node:confirmNode}=useConfirm();
  const canLink=canLoadTeacherUsers(me),{resource,reload}=useResource(canLink?'teacher-users':null,s=>teacherUsers(me,s)),staff=resource.status==='ready'?resource.data:[];
  const controller=useRecordForm({initial:teacherDraft(original),fields:teacherFields,onSave:save,onDiscard:()=>{setRejected(false);onCancel();},busy,isNew:!original,controlPanel,onDirtyChange,leavePolicy:controlPanel&&!original?'prompt':'none'});
  const {draft,setDraft,form}=controller;
  const update=<K extends keyof TeacherDraft,>(k:K,v:TeacherDraft[K])=>setDraft(d=>({...d,[k]:v}));
  const toggle=(k:'subjects'|'languages',v:string)=>update(k,draft[k].includes(v)?draft[k].filter(x=>x!==v):[...draft[k],v]);
  // الخانات موصوفة في `validation.ts`: الشاشة بتربط بس، والرسالة والفوكس من العقد.
  const gender=form.field('gender');
  async function save(values:TeacherDraft){
    if(busy||saveBlocked)return {saved:false as const};
    // العقد قال إن الخانات سليمة والبيانات نفسها مرفوضة (ربط حساب مش مسموح، مادة أو لغة مش معروفة): رسالة عامة (D9).
    if(!teacherBody(values,original,staff,canLink)){setRejected(true);return;}
    setRejected(false);
    if(original&&original.user_id!==null&&values.user_id!==original.user_id&&!(await ask({title:values.user_id===null?(canLink?'هتفك ربط حساب المستخدم عن ملف المدرس. تقدر تربطه تاني بعدين. تكمّل؟':'هتفك ربط حساب المستخدم عن ملف المدرس. اللي يقدر يربطه تاني هو المالك بس. تكمّل؟'):'هتغيّر الحساب المرتبط بملف المدرس. تكمّل؟',confirmLabel:'تكملة'})))return;
    if(original&&values.active!==original.active&&!(await ask({title:'تأكيد تغيير حالة نشاط الملف؟',confirmLabel:'تأكيد'})))return;
    return await onSave(values,staff,original);
  }
  return <Panel as="form" variant="card" className="coordination-form" id={controller.formId} onSubmit={controller.submit} noValidate><SectionTitle>{original?'تعديل ملف المدرس':'مدرس جديد'}</SectionTitle>{confirmNode}
    <FormErrorSummary {...form.summary}/>{rejected&&form.general&&<ErrorState code="form_invalid"/>}{controller.saveFailed&&<ErrorState code="internal"/>}
    <FormSection disabled={controller.busy}><TextField label="اسم المدرس" maxLength={120} value={draft.name} onChange={v=>update('name',v)} {...form.field('name')}/>
    <LabelSelect label="النوع" value={draft.gender} options={labels.teacher_genders} onChange={v=>update('gender',v)} id={gender.id} required={gender.required} invalid={gender.invalid} message={gender.error}/>
    <FormSection legend="المواد">{labels.teacher_subjects.map(l=><CheckField key={l.key} ariaLabel={l.label} label={l.label} checked={draft.subjects.includes(l.key)} onChange={()=>toggle('subjects',l.key)}/>)}</FormSection>
    <FormSection legend="لغات التدريس">{labels.teacher_languages.map(l=><CheckField key={l.key} ariaLabel={l.label} label={l.label} checked={draft.languages.includes(l.key)} onChange={()=>toggle('languages',l.key)}/>)}</FormSection>
    <TextField label="الحد الأسبوعي بالدقائق" type="number" min={1} max={10080} step={1} value={draft.max_weekly_minutes} onChange={v=>update('max_weekly_minutes',v)} {...form.field('max_weekly_minutes')}/>
    <CheckField ariaLabel="نشط" label="نشط" checked={draft.active} onChange={v=>update('active',v)}/>
    {original&&original.active!==draft.active&&<p className="hint">{draft.active?'التفعيل بيرفع تعليق الحساب المرتبط بس، لو فيه. الجلسات القديمة المعلقة مش بترجع.':'الإيقاف العادي ممكن يترفض لو فيه حجوزات. استخدم تعليق الطوارئ للضرورة بس.'}</p>}
    {canLink&&<>{resource.status==='loading'&&<LoadingState/>}{resource.status==='error'&&<ErrorState message={resource.message} retry={reload}/>}<SearchSelect label="حساب المدرس" value={draft.user_id??''} disabled={resource.status!=='ready'} emptyLabel="بدون حساب" options={[...(original?.user_id&&!staff.some(u=>u.id===original.user_id)?[{key:original.user_id,label:'الحساب المرتبط حاليًا'}]:[]),...staff.map(u=>({key:u.id,label:u.name}))]} onChange={v=>update('user_id',v||null)} /></>}
    {!canLink&&<p className="hint">اختيار حساب جديد للمالك فقط. {original?.user_id?'الملف مرتبط بحساب.':'الملف غير مرتبط بحساب.'}</p>}
    {original?.user_id&&draft.user_id===null&&<p className="hint">لو فيه حجوزات على المدرس، الحفظ هيترفض وهتلاقي السبب هنا.</p>}
    {!canLink&&original?.user_id&&draft.user_id!==null&&<LinkButton type="button" onClick={()=>update('user_id',null)}>فك ربط الحساب</LinkButton>}
    {!canLink&&original?.user_id&&draft.user_id===null&&<LinkButton type="button" onClick={()=>update('user_id',original.user_id)}>إبقاء الربط</LinkButton>}
    </FormSection>{!controller.hosted&&<div className="screen-actions"><ActionButton type="submit" shape="legacy" className="primary-action" disabled={controller.busy||saveBlocked} label="حفظ" /><LinkButton type="button" disabled={controller.busy} onClick={controller.discard}>رجوع</LinkButton></div>}</Panel>;
}
