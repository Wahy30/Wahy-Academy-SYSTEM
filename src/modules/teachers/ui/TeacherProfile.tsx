import { Panel, useConfirm, NameText, StatusBadge, ActionButton, LinkButton, DetailList, DetailItem } from '../../../web/ui';
import { useEffect, useState } from 'react';
import type { Me } from '../../../web/api';
import { FormViewLayout, FormSheet, type RecordSaveResult, type RecordSaveIntent } from '../../../web/form';
import { usePanelHistory } from '../../../web/use-panel-history';
import { labelFor } from '../../../web/labels';
import { writeAvailability, writeTeachers, type TeacherLabels, type Profile, type Staff, type Slot, type Teacher } from './client';
import { TeacherForm } from './TeacherForm';
import { WeeklyAvailability } from './WeeklyAvailability';
import { AvailabilityPreview } from './AvailabilityPreview';
import { SuspendTeacherDialog } from './SuspendTeacherDialog';
import { TeacherLinkForm } from './TeacherLinkForm';
import { SuspensionHistory } from './SuspensionHistory';
import type { TeacherDraft, SlotDraft } from './validation';
export function TeacherProfile({me,profile,labels,busy,onSave,onSlotSave,onSlotDelete,onSuspend,saveBlocked=false,onEditingChange,onEditDiscard}:{me:Me;profile:Profile;labels:TeacherLabels;busy:boolean;onSave:(draft:TeacherDraft,staff:readonly Staff[],original?:Teacher,beforeReload?:()=>void)=>RecordSaveResult|Promise<RecordSaveResult>;onSlotSave:(draft:SlotDraft,slot?:Slot)=>void;onSlotDelete:(slot:Slot)=>void;onSuspend:(reason:string,note:string)=>void;saveBlocked?:boolean;onEditingChange?:(editing:boolean)=>void;onEditDiscard?:()=>void}){
  // 8 ديسمبر 2026: تعديل الملف وحوار تعليق الطوارئ بيدخلوا الهيستوري — الرجوع بيقفلهم ويفضل على الملف،
  // ولو فيه تعديل مش محفوظ في الفورم بيسأل قبل ما يضيّعه.
  const [formDirty,setFormDirty]=useState(false),[formBusy,setFormBusy]=useState(false);
  const {ask,node:dialogNode}=useConfirm();
  const panel=usePanelHistory<'edit'|'suspend'>(()=>{setFormDirty(false);onEditDiscard?.();},{isDirty:()=>formDirty||busy||formBusy,onBlocked:()=>{if(!busy&&!formBusy)void askDiscard();}});
  const editing=panel.open==='edit',suspending=panel.open==='suspend';
  useEffect(()=>{onEditingChange?.(editing);return ()=>onEditingChange?.(false);},[editing,onEditingChange]);
  function closeEdit(){panel.closePanel();setFormDirty(false);setFormBusy(false);onEditDiscard?.();}
  function leaveEdit(){panel.dismiss();setFormDirty(false);setFormBusy(false);onEditDiscard?.();}
  function saveEdit(draft:TeacherDraft,staff:readonly Staff[],original?:Teacher,intent?:RecordSaveIntent){
    return onSave(draft,staff,original,()=>{if(intent==='leave')panel.dismiss();else panel.closePanel();setFormDirty(false);setFormBusy(false);});
  }
  async function askDiscard(){if(await ask({title:'فيه تعديل مش محفوظ',body:'لو رجعت دلوقتي، اللي كتبته في ملف المدرس هيتلغي.',confirmLabel:'سيب التعديل'}))closeEdit();}
  const t=profile.teacher,write=writeTeachers(me),availability=writeAvailability(me,t);
  return <FormViewLayout density="compact"><FormSheet>{dialogNode}<Panel><div className="screen-heading"><div><h3><NameText>{t.name}</NameText></h3><StatusBadge tone={t.active?'success':'neutral'}>{t.active?'نشط':'مش نشط'}</StatusBadge></div><div className="screen-actions">{write&&<ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(busy||editing||suspending) }} label={<>تعديل الملف</>} onClick={()=>panel.openPanel('edit')} />}{write&&t.active&&<LinkButton type="button" disabled={busy||editing||suspending} onClick={()=>panel.openPanel('suspend')}>تعليق الطوارئ</LinkButton>}</div></div>
    <DetailList variant="boxed" baseClassName=""><DetailItem label="النوع">{labelFor(labels.teacher_genders,t.gender)}</DetailItem>{t.subjects.length>0&&<DetailItem label="المواد">{t.subjects.map(k=>labelFor(labels.teacher_subjects,k)).join('، ')}</DetailItem>}{t.languages.length>0&&<DetailItem label="اللغات">{t.languages.map(k=>labelFor(labels.teacher_languages,k)).join('، ')}</DetailItem>}<DetailItem label="الحد الأسبوعي">{t.max_weekly_minutes} دقيقة</DetailItem><DetailItem label="الحساب">{t.user_id?'مرتبط':'غير مرتبط'}</DetailItem></DetailList>
    {!t.active&&!write&&<p className="hint">الملف مش نشط. سبب الإيقاف وسجل التعليق متاحين للإدارة.</p>}</Panel>
    {write&&<SuspensionHistory me={me} teacherId={t.id} active={t.active} labels={labels}/>}
    {write&&editing&&<TeacherForm me={me} labels={labels} original={t} busy={busy} saveBlocked={saveBlocked} guardOnLeave onSave={saveEdit} onCancel={closeEdit} onDirtyChange={setFormDirty} onBusyChange={setFormBusy} onLeaveDiscard={leaveEdit}/>}
    {write&&t.active&&suspending&&<SuspendTeacherDialog teacher={t} labels={labels} busy={busy} onCancel={()=>panel.closePanel()} onSuspend={onSuspend}/>}
    {availability&&'default_join_url' in profile&&<TeacherLinkForm teacherId={t.id} initial={profile.default_join_url??null} locked={busy||editing||suspending}/>}
    <WeeklyAvailability profile={profile} writable={availability} busy={busy||editing||suspending} onSave={onSlotSave} onDelete={onSlotDelete}/>
    <AvailabilityPreview me={me} profile={profile}/>
  </FormSheet></FormViewLayout>;
}
