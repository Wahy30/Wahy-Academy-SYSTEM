import { Panel, ActionButton, LOCAL_ACTION, ResumeAfterReview, NameText, EmptyState, ErrorState, UpdatingNotice, FilterBar, LoadingState, PageHeader, StatusBadge, UnavailablePage, useConfirm, AddButton, RefreshButton, LinkButton } from '../../../web/ui';
import { useState } from 'react';
import { SearchInput, useDebouncedValue } from '../../../web/search';
import { permissionScope } from '../../../web/access';
import type { Me } from '../../../web/api';
import { ListView } from '../../../web/list/ListView';
import { useMutation } from '../../../web/useMutation';
import { LABELS_STALE_MS, RECORD_STALE_MS, useResource } from '../../../web/useResource';
import { labelFor } from '../../../web/labels';
import { deleteAvailability, getMyTeacher, getTeacherProfile, listTeachers, readTeachers, saveAvailability, saveTeacher, suspendTeacher, teacherLabels, writeAvailability, writeTeachers, type Profile, type Staff, type Slot, type Teacher } from './client';
import { TeacherProfile } from './TeacherProfile';
import { TeacherForm } from './TeacherForm';
import { recordPanel, useToolbar } from '../../../web/shell/ControlPanel';
import { FilterSelect, filterFacets, optionLabel, type FilterOption } from '../../../web/control-panel/FilterControls';

const ACTIVE_OPTIONS:FilterOption[]=[{value:'true',label:'نشط'},{value:'false',label:'مش نشط'}];
import type { TeacherDraft, SlotDraft } from './validation';
// م٤: القايمة/الإضافة/الملف مسارات (`#/teachers`, `#/teachers/new`, `#/teachers/<id>`) مش state جوه الشاشة.
// «مدرسيني» مش مسار لوحده: هي الصفحة نفسها لحساب صلاحيته «قراءة ملفه بس»، واسمها في الشريط «المدرسين».
type View={kind:'list'|'create'|'mine'}|{kind:'profile';id:string};
export function Teachers({me,record,onOpen,onCreate,onBack}:{me:Me;record?:string;onOpen:(id:string)=>void;onCreate:()=>void;onBack:()=>void}){
  const own=permissionScope(me,'teachers.read')==='own',allowed=readTeachers(me),writer=writeTeachers(me);
  const view:View=record==='new'?{kind:'create'}:record?{kind:'profile',id:record}:own?{kind:'mine'}:{kind:'list'};
  const [active,setActive]=useState(''),[nameInput,setNameInput]=useState(''),[reviewing,setReviewing]=useState(false),[notice,setNotice]=useState(''),[revision,setRevision]=useState(0);
  const mutation=useMutation(),busy=mutation.pending||mutation.uncertain;
  const [editingTeacher,setEditingTeacher]=useState(false),[editConflict,setEditConflict]=useState(false);
  // 8 ديسمبر 2026: إشارة التكرار في حقل مستقل عن الرسالة، والسؤال بنفس كومبوننت التأكيد.
  const {ask,node:confirmNode}=useConfirm(),[duplicateName,setDuplicateName]=useState(false);
  const labels=useResource(allowed?'teacher-labels':null,teacherLabels,LABELS_STALE_MS);
  // بحث الاسم بالكومبوننت المشترك — على السيرفر على كل المدرسين.
  const search=useDebouncedValue(nameInput.trim());
  const list=useResource(allowed&&(view.kind==='list'||(view.kind==='create'&&reviewing))?JSON.stringify(['teachers',active,search]):null,s=>listTeachers(me,active,s,search));
  const detail=useResource(allowed&&view.kind==='mine'?'mine':allowed&&view.kind==='profile'?'teacher:'+view.id:null,s=>view.kind==='mine'?getMyTeacher(me,s):getTeacherProfile(me,view.kind==='profile'?view.id:'',s),RECORD_STALE_MS,true); // م٤: كاش السجل ٥ دقايق
  const current=detail.resource.status==='ready'?detail.resource.data:null, catalogs=labels.resource.status==='ready'?labels.resource.data:null;
  // شريط التحكم المشترك (C): البحث وفلتر الحالة والتحديث في الشريط على القايمة، والملف المفتوح بيظهر كسجل في المسار.
  const listFilters=<FilterSelect label="الحالة" value={active} options={ACTIVE_OPTIONS} allLabel="كل الحالات" disabled={busy} onChange={setActive}/>;
  const listActions=<>{writer&&<AddButton noun="مدرس" busy={busy} onClick={()=>leave(onCreate)}/>}<RefreshButton onClick={list.reload} busy={busy} /></>;
  const searchCfg={label:'بحث بالاسم',value:nameInput,onChange:setNameInput,placeholder:'اكتب اسم المدرس'};
  const listMode=view.kind==='list'&&!!catalogs;
  const panel=listMode?{search:searchCfg,filters:listFilters,actions:listActions,facets:filterFacets([{id:'active',label:'الحالة',value:active,display:optionLabel(ACTIVE_OPTIONS,active),onRemove:()=>setActive('')}])}
    :view.kind==='profile'&&!own?recordPanel(current?current.teacher.name:null,()=>leave(onBack)):{};
  const registered=useToolbar(panel,JSON.stringify([view,listMode,nameInput,active,busy,current?.teacher.name??null]));
  function leave(go:()=>void){if(busy)return;setNotice('');go();}
  async function submit(operation:(signal:AbortSignal)=>Promise<Profile>,retainDraft=false,beforeReload?:()=>void){
    if(mutation.uncertain||mutation.pending)return null;
    const result=await mutation.run(operation);
    if(result.status==='success'){
      beforeReload?.();
      setNotice('اتحفظ.');
      if(!retainDraft||view.kind!=='create')setRevision(r=>r+1);
      if(view.kind==='create'){if(!retainDraft)leave(()=>onOpen(result.data.teacher.id));}
      else detail.reload();
      list.reload();
    }else if(result.status==='error'&&result.code==='conflict'){
      setNotice('');
      // Retain the editor and its version until explicit discard/reload.
      if(retainDraft&&view.kind!=='create')setEditConflict(true);
      else {if(!retainDraft)setRevision(r=>r+1);detail.reload();list.reload();}
    }else if(result.status==='uncertain'){setNotice('');setReviewing(false);setRevision(r=>r+1);}else if(result.status==='error'&&!retainDraft){setRevision(r=>r+1);}
    return result;
  }
  // 8 ديسمبر 2026: الاسم المكرر بيرجع possible_duplicate والسيرفر بيقبل الإعادة بعلم confirm_duplicate.
  // الإشارة في حقل مستقل (duplicateName)، والسؤال بنفس كومبوننت التأكيد.
  async function save(draft:TeacherDraft,staff:readonly Staff[],original?:Teacher,beforeReload?:()=>void){
    if(!writer)return;
    if(view.kind==='create'){
      let result=await submit(s=>saveTeacher(me,draft,staff,s),true);
      if(result?.status==='error'&&result.reason==='possible_duplicate'){
        setDuplicateName(true);
        if(await ask({title:'فيه سجل بنفس الاسم',body:'فيه مدرّس مسجّل بنفس الاسم. لو ده مدرّس تاني فعلًا، أكّد الإضافة.',confirmLabel:'أضفه'})){
          setDuplicateName(false);
          result=await submit(s=>saveTeacher(me,draft,staff,s,undefined,true),true);
        }
      }
      if(result?.status==='success'){
        const id=result.data.teacher.id;
        return {saved:true as const,afterSave:()=>onOpen(id)};
      }
      return {saved:false as const};
    }
    if(current){
      if(editConflict||(original&&original.id!==current.teacher.id))return {saved:false as const};
      const result=await submit(s=>saveTeacher(me,draft,staff,s,original??current.teacher),!!original,beforeReload);
      return result?.status==='success'?{saved:true as const}:{saved:false as const};
    }
  }
  function saveSlot(draft:SlotDraft,slot?:Slot){if(!current||!writeAvailability(me,current.teacher) )return;void submit(s=>saveAvailability(me,current,draft,s,slot));}
  function deleteSlot(slot:Slot){if(!current||!writeAvailability(me,current.teacher) )return;void submit(s=>deleteAvailability(me,current,slot,s));}
  function suspend(reason:string,note:string){if(!current||!writer )return;void submit(s=>suspendTeacher(me,current.teacher,reason,note,s));}
  function discardTeacherEdit(){if(editConflict){setEditConflict(false);mutation.resetAfterReview();detail.reload();list.reload();}}
  function review(){if(!mutation.uncertain||mutation.pending)return;setReviewing(true);setRevision(r=>r+1);if(view.kind==='create'){setActive('');list.reload();}else detail.reload();}
  const reviewed=reviewing&&(view.kind==='create'?list.resource.status==='ready':detail.resource.status==='ready');
  if(!allowed)return <UnavailablePage variant="section" need="محتاجة صلاحية قراءة المدرسين." />;
  return <section className="coordination-teachers">{confirmNode}<PageHeader/>
    {notice&&<p role="status">{notice}</p>}{mutation.message&&!duplicateName&&<ErrorState code={mutation.code}/>}
    {duplicateName&&!busy&&<p className="hint" role="status">الاسم متكرر — الإضافة محتاجة تأكيدك.</p>}
    {mutation.uncertain&&<><p className="hint">راجع البيانات من النظام قبل أي محاولة جديدة. لو الإجراء اتنفذ فعلًا، متكررهوش.</p><ActionButton shape="legacy" reasonVisible={false} label="مراجعة البيانات من النظام" action={LOCAL_ACTION} onClick={review} />{reviewed&&<ResumeAfterReview kind="edit" onResume={()=>{mutation.resetAfterReview();setReviewing(false);if(view.kind==='create')leave(onBack);}}/>}</>}
    {view.kind!=='list'&&!own&&<LinkButton type="button" disabled={busy} onClick={()=>leave(onBack)}>رجوع للمدرسين</LinkButton>}
    {labels.resource.status==='loading'&&<LoadingState/>}{labels.resource.status==='error'&&<ErrorState code={labels.resource.code} read network={labels.resource.network} retry={labels.reload}/>}
    {catalogs&&view.kind==='list'&&<>{!registered&&<FilterBar><SearchInput {...searchCfg} disabled={busy}/>{listFilters}{listActions}</FilterBar>}
      {list.resource.status==='loading'&&<LoadingState/>}{list.resource.status==='error'&&<ErrorState code={list.resource.code} read network={list.resource.network} retry={list.reload}/>}
      {list.resource.status==='ready'&&(()=>{const rows=list.resource.data;return <>{list.resource.data.length>=500&&<p className="hint">القائمة بتعرض أول 500 نتيجة بس. البحث بيشمل كل المدرسين.</p>}{rows.length===0?<EmptyState/>:<ListView label="قائمة المدرسين" rows={rows} rowKey={t=>t.id} tableLayout="responsive" columns={[
      { key:'teacher', label:'المدرس', render:t=><><NameText>{t.name}</NameText></> },
      { key:'subjects', label:'المواد', render:t=><>{t.subjects.map(k=>labelFor(catalogs.teacher_subjects,k)).join('، ')||'غير محدد'}</> },
      { key:'status', label:'الحالة', render:t=><><StatusBadge tone={t.active?'success':'neutral'}>{t.active?'نشط':'مش نشط'}</StatusBadge></> },
      { key:'profile', label:'الملف', render:t=><><LinkButton type="button" disabled={busy} onClick={()=>leave(()=>onOpen(t.id))}>فتح الملف</LinkButton></> }
    ]}/>}</>;})()}</>}
    {labels.resource.status==='ready'&&view.kind==='create'&&writer&&<><TeacherForm controlPanel key={revision} me={me} labels={labels.resource.data} busy={busy} onSave={(draft,staff,original)=>save(draft,staff,original)} onCancel={()=>leave(onBack)}/>{reviewing&&list.resource.status==='loading'&&<LoadingState/>}{reviewing&&list.resource.status==='error'&&<ErrorState code={list.resource.code} read network={list.resource.network} retry={review}/>}
    {reviewing&&list.resource.status==='ready'&&<Panel><h3>راجع المدرسين المسجلين</h3>{list.resource.data.length>=500&&<p className="hint">النتائج محدودة. لو الملف ما ظهرش، ده مش معناه إن الحفظ فشل.</p>}{list.resource.data.map(t=><p key={t.id}><NameText>{t.name}</NameText></p>)}</Panel>}</>}
    {(view.kind==='profile'||view.kind==='mine')&&<><RefreshButton onClick={()=>{setRevision(r=>r+1);detail.reload();}} target="الملف" busy={busy||editingTeacher} /><UpdatingNotice show={detail.refreshing}/>{detail.resource.status==='loading'&&<LoadingState/>}{detail.resource.status==='error'&&<ErrorState code={detail.resource.code} read network={detail.resource.network} retry={mutation.uncertain?review:detail.reload}/>}
    {current&&labels.resource.status==='ready'&&<TeacherProfile key={current.teacher.id+':'+revision} me={me} profile={current} labels={labels.resource.data} busy={busy} saveBlocked={editConflict} onEditingChange={setEditingTeacher} onEditDiscard={discardTeacherEdit} onSave={save} onSlotSave={saveSlot} onSlotDelete={deleteSlot} onSuspend={suspend}/>}</>}
  </section>;
}
