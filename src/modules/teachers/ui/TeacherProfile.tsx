import { Panel } from '../../../web/ui/Panel';
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { FormViewLayout, FormSheet } from '../../../web/form';
import { useConfirm } from '../../../web/ui/dialog';
import { usePanelHistory } from '../../../web/use-panel-history';
import { NameText, StatusBadge } from '../../../web/ui/components';
import { labelFor } from '../../../web/labels';
import { writeAvailability, writeTeachers, type TeacherLabels, type Profile, type Staff, type Slot } from './client';
import { TeacherForm } from './TeacherForm';
import { WeeklyAvailability } from './WeeklyAvailability';
import { AvailabilityPreview } from './AvailabilityPreview';
import { SuspendTeacherDialog } from './SuspendTeacherDialog';
import { TeacherLinkForm } from './TeacherLinkForm';
import { SuspensionHistory } from './SuspensionHistory';
import type { TeacherDraft, SlotDraft } from './validation';
import { ActionButton, LinkButton } from '../../../web/ui/actions';
export function TeacherProfile({me,profile,labels,busy,onSave,onSlotSave,onSlotDelete,onSuspend}:{me:Me;profile:Profile;labels:TeacherLabels;busy:boolean;onSave:(draft:TeacherDraft,staff:readonly Staff[])=>void;onSlotSave:(draft:SlotDraft,slot?:Slot)=>void;onSlotDelete:(slot:Slot)=>void;onSuspend:(reason:string,note:string)=>void}){
  // 8 ديسمبر 2026: تعديل الملف وحوار تعليق الطوارئ بيدخلوا الهيستوري — الرجوع بيقفلهم ويفضل على الملف،
  // ولو فيه تعديل مش محفوظ في الفورم بيسأل قبل ما يضيّعه.
  const [formDirty,setFormDirty]=useState(false);
  const {ask,node:dialogNode}=useConfirm();
  const panel=usePanelHistory<'edit'|'suspend'>(()=>setFormDirty(false),{isDirty:()=>formDirty,onBlocked:()=>{void askDiscard();}});
  const editing=panel.open==='edit',suspending=panel.open==='suspend';
  async function askDiscard(){if(await ask({title:'فيه تعديل مش محفوظ',body:'لو رجعت دلوقتي، اللي كتبته في ملف المدرس هيتلغي.',confirmLabel:'سيب التعديل'}))panel.closePanel();}
  const t=profile.teacher,write=writeTeachers(me),availability=writeAvailability(me,t);
  return <FormViewLayout><FormSheet>{dialogNode}<Panel ><div className="screen-heading"><div><h3><NameText>{t.name}</NameText></h3><StatusBadge tone={t.active?'success':'neutral'}>{t.active?'نشط':'مش نشط'}</StatusBadge></div><div className="screen-actions">{write&&<ActionButton shape="legacy" reasonVisible={false} className="primary-action" action={{ visible: true, allowed: !(busy||editing||suspending) }} label={<>تعديل الملف</>} onClick={()=>panel.openPanel('edit')} />}{write&&t.active&&<LinkButton type="button" disabled={busy||editing||suspending} onClick={()=>panel.openPanel('suspend')}>تعليق الطوارئ</LinkButton>}</div></div>
    <dl className="coordination-details"><dt>النوع</dt><dd>{labelFor(labels.teacher_genders,t.gender)}</dd>{t.subjects.length>0&&<><dt>المواد</dt><dd>{t.subjects.map(k=>labelFor(labels.teacher_subjects,k)).join('، ')}</dd></>}{t.languages.length>0&&<><dt>اللغات</dt><dd>{t.languages.map(k=>labelFor(labels.teacher_languages,k)).join('، ')}</dd></>}<dt>الحد الأسبوعي</dt><dd>{t.max_weekly_minutes} دقيقة</dd><dt>الحساب</dt><dd>{t.user_id?'مرتبط':'غير مرتبط'}</dd></dl>
    {!t.active&&!write&&<p className="hint">الملف مش نشط. سبب الإيقاف وسجل التعليق متاحين للإدارة.</p>}</Panel>
    {write&&<SuspensionHistory me={me} teacherId={t.id} active={t.active} labels={labels}/>}
    {write&&editing&&<TeacherForm me={me} labels={labels} original={t} busy={busy} onSave={onSave} onCancel={()=>panel.closePanel()} onDirtyChange={setFormDirty}/>}
    {write&&t.active&&suspending&&<SuspendTeacherDialog teacher={t} labels={labels} busy={busy} onCancel={()=>panel.closePanel()} onSuspend={onSuspend}/>}
    {availability&&'default_join_url' in profile&&<TeacherLinkForm teacherId={t.id} initial={profile.default_join_url??null} locked={busy||editing||suspending}/>}
    <WeeklyAvailability profile={profile} writable={availability} busy={busy||editing||suspending} onSave={onSlotSave} onDelete={onSlotDelete}/>
    <AvailabilityPreview me={me} profile={profile}/>
  </FormSheet></FormViewLayout>;
}
