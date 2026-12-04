import { useRef, useState } from 'react';
import { UnsavedPrompt } from '../../../web/unsaved-prompt';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { LABELS_STALE_MS, useResource } from '../../../web/useResource';
import { ErrorState, LoadingState, PageHeader } from '../../../web/components';
import { readConflicts, canBookSubscription, familyNames, getSubscription, listSubscriptions, readFamilyNames, readSubscriptions, subscriptionLabels } from './client';
import { defaultSubscriptions } from './validation';
import { SubscriptionFilters, SubscriptionList } from './SubscriptionList';
import { SubscriptionDetail } from './SubscriptionDetail';
import { LessonConflicts } from './LessonConflicts';
import { Packages } from './Packages';
import { SubscriptionForm } from './SubscriptionForm';
import { LifecycleEditor, SubscriptionActions } from './SubscriptionActions';
import { CapacityWarning } from './CapacityWarning';
import type { BookingCapacity, LifecycleKind, LifecycleResult, Subscription, SubscriptionLabels } from './types';
export function Subscriptions({me,initialStatus}:{me:Me;initialStatus?:string}){
  if(!readSubscriptions(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <SubscriptionScreen key={me.user.id+accessKey(me)} me={me} initialStatus={initialStatus}/>;
}
function SubscriptionScreen({me,initialStatus}:{me:Me;initialStatus?:string}){
  const [dirty,setDirty]=useState(false),[pendingNav,setPendingNav]=useState<(()=>void)|null>(null),saveRef=useRef<(()=>Promise<boolean>)|null>(null);
  // B8-03: التابات حرة. لو الفورم متغيّر نسأل، ولو مالمسناهوش ننتقل علطول. فورم الإيقاف/الاستئناف وتفاصيل التضارب لسه بيقفلوا التابات.
  function go(view:'list'|'packages'|'conflicts'){const nav=()=>{setForm(null);setView(view);setId(null);clearSummary();setDirty(false);setPendingNav(null);};if(form&&!form.kind&&dirty)setPendingNav(()=>nav);else nav();}
  const [view,setView]=useState<'list'|'packages'|'conflicts'>('list'),[id,setId]=useState<string|null>(null),[query,setQuery]=useState(()=>({...defaultSubscriptions(),...(initialStatus==='active'||initialStatus==='paused'||initialStatus==='stopped'?{status:initialStatus}:{})})),[conflictDetailOpen,setConflictDetailOpen]=useState(false);
  const [form,setForm]=useState<{old?:Subscription;kind?:LifecycleKind}|null>(null),[savedCapacity,setSavedCapacity]=useState<BookingCapacity|null>(null),[resumeSummary,setResumeSummary]=useState<LifecycleResult['resumeSummary']>(undefined);
  function clearSummary(){setSavedCapacity(null);setResumeSummary(undefined);}
  const tabsLocked=(!!form&&!!form.kind)||conflictDetailOpen;
  const labels=useResource('subscription-labels',s=>subscriptionLabels(me,s),LABELS_STALE_MS);
  const list=useResource(view==='list'&&!id&&!form?JSON.stringify(query):null,s=>listSubscriptions(me,query,s));
  return <section dir="rtl" className="coordination-subscriptions"><PageHeader title="الاشتراكات" action={<div className="screen-actions"><button type="button" disabled={tabsLocked} aria-pressed={view==='list'} onClick={()=>go('list')}>الاشتراكات</button><button type="button" disabled={tabsLocked} aria-pressed={view==='packages'} onClick={()=>go('packages')}>الباقات</button>{readConflicts(me)&&<button type="button" disabled={tabsLocked} aria-pressed={view==='conflicts'} onClick={()=>go('conflicts')}>تضاربات الحصص</button>}{canBookSubscription(me)&&!form&&view==='list'&&!id&&<button type="button" className="primary-action" onClick={()=>setForm({})}>إنشاء اشتراك</button>}</div>}/>
    {pendingNav&&<UnsavedPrompt onSave={()=>{const nav=pendingNav;void saveRef.current?.().then(ok=>{if(ok)nav();else setPendingNav(null);});}} onDiscard={()=>pendingNav()} onStay={()=>setPendingNav(null)}/>}
    {view==='conflicts'?<LessonConflicts me={me} onDetailOpen={setConflictDetailOpen}/>:labels.resource.status==='error'?<ErrorState message={labels.resource.message} retry={labels.reload}/>:labels.resource.status!=='ready'?<LoadingState/>:form?form.kind&&form.old?<LifecycleEditor key={form.old.id+form.kind} me={me} subscription={form.old} kind={form.kind} labels={labels.resource.data} onCancel={()=>setForm(null)} onSaved={r=>{setForm(null);setId(r.subscription.id);setSavedCapacity(r.capacity??null);setResumeSummary(r.resumeSummary);list.reload();}}/>:<SubscriptionForm key={form.old?.id??'new'} me={me} old={form.old} labels={labels.resource.data} onDirty={setDirty} saveRef={saveRef} onCancel={()=>setForm(null)} onSaved={(sub,capacity)=>{setForm(null);setId(sub.id);setSavedCapacity(capacity??null);setResumeSummary(undefined);list.reload();}}/>:view==='packages'?<Packages me={me} labels={labels.resource.data.packages}/>:id?<><button type="button" className="link" onClick={()=>{setId(null);clearSummary();}}>رجوع للقائمة</button>{savedCapacity&&<CapacityWarning capacity={savedCapacity}/>} {resumeSummary&&<section className="card" role="status">الرجوع: تضاربات {resumeSummary.conflicts} · حصص أُعيد توليدها {resumeSummary.regenerated} · المدرس غير متاح: {resumeSummary.teacher_unavailable?'نعم':'لا'}</section>}<DetailLoader key={id} me={me} id={id} labels={labels.resource.data} onChange={old=>{clearSummary();setForm({old});}} onLifecycle={(old,kind)=>{clearSummary();setForm({old,kind});}}/></>:<><SubscriptionFilters me={me} query={query} labels={labels.resource.data} onApply={setQuery}/>{list.resource.status==='ready'?<SubscriptionList me={me} data={list.resource.data} labels={labels.resource.data} onOpen={newId=>{clearSummary();setId(newId);}}/>:list.resource.status==='error'?<ErrorState message={list.resource.message} retry={list.reload}/>:<LoadingState/>}</>}</section>;
}
function DetailLoader({me,id,labels,onChange,onLifecycle}:{me:Me;id:string;labels:SubscriptionLabels;onChange:(s:Subscription)=>void;onLifecycle:(s:Subscription,kind:LifecycleKind)=>void}){
  const detail=useResource(id,s=>getSubscription(me,id,s));
  const sub=detail.resource.status==='ready'?detail.resource.data:null;
  const family=useResource(sub&&readFamilyNames(me)?sub.family_id:null,s=>familyNames(me,sub!.family_id,s));
  if(detail.resource.status==='error')return <ErrorState message={detail.resource.message} retry={detail.reload}/>;
  if(!sub)return <LoadingState/>;
  return <><SubscriptionDetail me={me} subscription={sub} labels={labels} family={family.resource.status==='ready'?family.resource.data:null} familyPending={family.resource.status==='loading'}/><SubscriptionActions me={me} subscription={sub} onChange={()=>onChange(sub)} onLifecycle={kind=>onLifecycle(sub,kind)}/></>;
}
