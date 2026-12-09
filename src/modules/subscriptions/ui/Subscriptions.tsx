import { Panel, ErrorState, LoadingState, PageHeader, SectionTabs, UnavailablePage, LinkButton } from '../../../web/ui';
import { useEffect, useRef, useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { LABELS_STALE_MS, useResource } from '../../../web/useResource';
import { useUnsavedGuard } from '../../../web/nav-guard';
import { readConflicts, canBookSubscription, familyNames, getSubscription, listSubscriptions, readFamilyNames, readSubscriptions, subscriptionLabels } from './client';
import { defaultSubscriptions } from './validation';
import { PagedSubscriptions, SubscriptionFilters } from './SubscriptionList';
import { SubscriptionDetail, type PreviousRef } from './SubscriptionDetail';
import { LessonConflicts } from './LessonConflicts';
import { Packages } from './Packages';
import { SubscriptionForm } from './SubscriptionForm';
import { LifecycleEditor, SubscriptionActions } from './SubscriptionActions';
import { CapacityWarning } from './CapacityWarning';
import type { BookingCapacity, LifecycleKind, LifecycleResult, Subscription, SubscriptionLabels } from './types';
// م٤: القايمة/الباقات/التضاربات/الإنشاء/السجل مسارات (#/subscriptions, #/subscriptions?tab=packages,
// #/subscriptions?tab=conflicts, #/subscriptions/new, #/subscriptions/<id>) مش state جوه الشاشة.
export function Subscriptions({me,initialStatus,record,tab,onOpen,onCreate,onTab,onBack,onOpenFamily}:{me:Me;initialStatus?:string;record?:string;tab?:string;onOpen:(id:string)=>void;onCreate:()=>void;onTab:(tab:'list'|'packages'|'conflicts')=>void;onBack:()=>void;onOpenFamily?:(id:string)=>void}){
  if(!readSubscriptions(me))return <UnavailablePage variant="section" need="محتاجة صلاحية قراءة الاشتراكات." />;
  return <SubscriptionScreen key={me.user.id+accessKey(me)} me={me} initialStatus={initialStatus} record={record} tab={tab} onOpen={onOpen} onCreate={onCreate} onTab={onTab} onBack={onBack} onOpenFamily={onOpenFamily}/>;
}
function SubscriptionScreen({me,initialStatus,record,tab,onOpen,onCreate,onTab,onBack,onOpenFamily}:{me:Me;initialStatus?:string;record?:string;tab?:string;onOpen:(id:string)=>void;onCreate:()=>void;onTab:(tab:'list'|'packages'|'conflicts')=>void;onBack:()=>void;onOpenFamily?:(id:string)=>void}){
  const [dirty,setDirty]=useState(false),saveRef=useRef<(()=>Promise<boolean>)|null>(null);
  // B8-03: التابات حرة. لو الفورم متغيّر نسأل (الحارس المركزي في الشل)، ولو مالمسناهوش ننتقل علطول.
  // فورم الإيقاف/الاستئناف وتفاصيل التضارب لسه بيقفلوا التابات.
  const view:'list'|'packages'|'conflicts'=tab==='packages'?'packages':tab==='conflicts'?'conflicts':'list';
  const id=record&&record!=='new'?record:null,creating=record==='new';
  const [query,setQuery]=useState(()=>({...defaultSubscriptions(),...(initialStatus==='active'||initialStatus==='paused'||initialStatus==='stopped'?{status:initialStatus}:{})})),[conflictDetailOpen,setConflictDetailOpen]=useState(false);
  const [form,setForm]=useState<{old?:Subscription;kind?:LifecycleKind}|null>(null),[savedCapacity,setSavedCapacity]=useState<BookingCapacity|null>(null),[resumeSummary,setResumeSummary]=useState<LifecycleResult['resumeSummary']>(undefined);
  // الفورم المفتوح: الإنشاء من المسار (`/new`)، والتعديل/الإيقاف من السجل المفتوح.
  const open=creating?{}:form;
  // الحارس: نفس شرط م٣.٥ — الفورم المتغيّر بيسأل قبل أي تنقّل (تاب، رجوع، أو منيو).
  useUnsavedGuard({dirty:!!open&&!open.kind&&dirty,save:()=>saveRef.current?saveRef.current():Promise.resolve(true),discard:()=>setDirty(false)});
  // بعد الإنشاء الناجح: الحارس بيقرا `dirty` المسجّل، و`setDirty(false)` ما وصلش له لسه لحظة `onOpen`،
  // فكان بيسأل «في تغييرات لسه ما اتحفظتش» والشاشة تفضل على الفورم. بننتقل بعد ما التسجيل يتحدّث.
  const [openAfterSave,setOpenAfterSave]=useState<string|null>(null);
  useEffect(()=>{if(openAfterSave&&!dirty){const target=openAfterSave;setOpenAfterSave(null);onOpen(target);}},[openAfterSave,dirty]);
  function clearSummary(){setSavedCapacity(null);setResumeSummary(undefined);}
  const tabsLocked=(!!open&&!!open.kind)||conflictDetailOpen;
  const labels=useResource('subscription-labels',s=>subscriptionLabels(me,s),LABELS_STALE_MS);
  const list=useResource(view==='list'&&!id&&!open?JSON.stringify(query):null,s=>listSubscriptions(me,query,s));
  const leave=(run:()=>void)=>{clearSummary();run();};
  return <section dir="rtl" className="coordination-subscriptions"><PageHeader/>
    <SectionTabs<'list'|'packages'|'conflicts'> label="أقسام الاشتراكات" choices={[['list','الاشتراكات'],['packages','الباقات'],...(readConflicts(me)?[['conflicts','تضاربات الحصص'] as const]:[])]} active={view} disabled={tabsLocked} onChange={key=>leave(()=>onTab(key))}/>
    {view==='conflicts'?<LessonConflicts me={me} onDetailOpen={setConflictDetailOpen}/>:labels.resource.status==='error'?<ErrorState code={labels.resource.code} read network={labels.resource.network} retry={labels.reload}/>:labels.resource.status!=='ready'?<LoadingState/>:open?open.kind&&open.old?<LifecycleEditor key={open.old.id+open.kind} me={me} subscription={open.old} kind={open.kind} labels={labels.resource.data} onCancel={()=>setForm(null)} onSaved={r=>{setForm(null);setSavedCapacity(r.capacity??null);setResumeSummary(r.resumeSummary);list.reload();onOpen(r.subscription.id);}}/>:<SubscriptionForm key={open.old?.id??'new'} me={me} old={open.old} labels={labels.resource.data} onOpenFamily={onOpenFamily} onDirty={setDirty} saveRef={saveRef} onCancel={()=>{setDirty(false);if(creating)onBack();else setForm(null);}} onSaved={(sub,capacity)=>{setDirty(false);setForm(null);setSavedCapacity(capacity??null);setResumeSummary(undefined);list.reload();setOpenAfterSave(sub.id);}}/>:view==='packages'?<Packages me={me} labels={labels.resource.data.packages}/>:id?<><LinkButton type="button" onClick={()=>leave(onBack)}>رجوع للقائمة</LinkButton>{savedCapacity&&<CapacityWarning capacity={savedCapacity}/>} {resumeSummary&&<Panel role="status">الرجوع: تضاربات {resumeSummary.conflicts} · حصص أُعيد توليدها {resumeSummary.regenerated} · المدرس مش متاح: {resumeSummary.teacher_unavailable?'نعم':'لا'}</Panel>}<DetailLoader key={id} me={me} id={id} labels={labels.resource.data} onOpen={onOpen} onChange={old=>{clearSummary();setForm({old});}} onLifecycle={(old,kind)=>{clearSummary();setForm({old,kind});}}/></>:<><SubscriptionFilters me={me} query={query} labels={labels.resource.data} onApply={setQuery} onCreate={canBookSubscription(me)&&!id?onCreate:undefined}/>{list.resource.status==='ready'?<PagedSubscriptions me={me} base={list.resource.data} query={query} labels={labels.resource.data} onOpen={newId=>{clearSummary();onOpen(newId);}}/>:list.resource.status==='error'?<ErrorState code={list.resource.code} read network={list.resource.network} retry={list.reload}/>:<LoadingState/>}</>}</section>;
}
function DetailLoader({me,id,labels,onChange,onLifecycle,onOpen}:{me:Me;id:string;labels:SubscriptionLabels;onChange:(s:Subscription)=>void;onLifecycle:(s:Subscription,kind:LifecycleKind)=>void;onOpen:(id:string)=>void}){
  const detail=useResource(id,s=>getSubscription(me,id,s));
  const sub=detail.resource.status==='ready'?detail.resource.data:null;
  // رقم الاشتراك السابق (٩ ديسمبر ٢٠٢٦): بيتجاب هنا لأن الملف ده عنده useResource/getSubscription أصلًا،
  // فالتفاصيل تفضل بلا استيراد web جديد (بوابة الطبقات بتمنع زيادة domain→web).
  const prev=useResource(sub?.replaces_subscription_id??null,s=>getSubscription(me,sub!.replaces_subscription_id!,s));
  const previous:PreviousRef|undefined=!sub?.replaces_subscription_id?undefined
    :prev.resource.status==='ready'?{state:'ready',reference:prev.resource.data.reference}
    :prev.resource.status==='error'?(prev.resource.code==='not_found'||prev.resource.code==='validation'?{state:'missing'}:{state:'error'})
    :{state:'loading'};
  const family=useResource(sub&&readFamilyNames(me)?sub.family_id:null,s=>familyNames(me,sub!.family_id,s));
  // ٩ ديسمبر ٢٠٢٦ (QA): لينك فيه معرّف مش بتاع اشتراك كان بيرجع ٤٠٠/٤٠٤ ويتعرض كخطأ عام «مش قادر أعرض
  // البيانات». القراءة بمعرّف واحد: أي ٤٠٠/٤٠٤ معناها إن الرابط مش بيشاور على سجل — بنقولها بالكلام.
  if(detail.resource.status==='error'){const code=detail.resource.code==='validation'||detail.resource.code==='not_found'?'not_found':detail.resource.code;return <ErrorState code={code} read network={detail.resource.network} retry={detail.reload}/>;}
  if(!sub)return <LoadingState/>;
  return <><SubscriptionDetail me={me} subscription={sub} labels={labels} onOpen={onOpen} previous={previous} family={family.resource.status==='ready'?family.resource.data:null} familyPending={family.resource.status==='loading'}/><SubscriptionActions me={me} subscription={sub} onChange={()=>onChange(sub)} onLifecycle={kind=>onLifecycle(sub,kind)}/></>;
}
