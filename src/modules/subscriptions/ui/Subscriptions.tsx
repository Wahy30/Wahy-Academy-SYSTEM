import { useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { ErrorState, LoadingState, PageHeader } from '../../../web/components';
import { canBookSubscription, familyNames, getSubscription, listSubscriptions, readFamilyNames, readSubscriptions, subscriptionLabels } from './client';
import { defaultSubscriptions } from './validation';
import { SubscriptionFilters, SubscriptionList } from './SubscriptionList';
import { SubscriptionDetail } from './SubscriptionDetail';
import { Packages } from './Packages';
import { SubscriptionForm } from './SubscriptionForm';
import { SubscriptionActions } from './SubscriptionActions';
import { CapacityWarning } from './CapacityWarning';
import type { BookingCapacity, Subscription, SubscriptionLabels } from './types';
export function Subscriptions({me}:{me:Me}){
  if(!readSubscriptions(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <SubscriptionScreen key={me.user.id+accessKey(me)} me={me}/>;
}
function SubscriptionScreen({me}:{me:Me}){
  const [view,setView]=useState<'list'|'packages'>('list'),[id,setId]=useState<string|null>(null),[query,setQuery]=useState(defaultSubscriptions);
  const [form,setForm]=useState<{old?:Subscription}|null>(null),[savedCapacity,setSavedCapacity]=useState<BookingCapacity|null>(null);
  const labels=useResource('subscription-labels',s=>subscriptionLabels(me,s));
  const list=useResource(view==='list'&&!id&&!form?JSON.stringify(query):null,s=>listSubscriptions(me,query,s));
  return <section dir="rtl" className="coordination-subscriptions"><PageHeader title="الاشتراكات" action={<div className="screen-actions"><button type="button" disabled={!!form} aria-pressed={view==='list'} onClick={()=>{setView('list');setId(null);setSavedCapacity(null);}}>الاشتراكات</button><button type="button" disabled={!!form} aria-pressed={view==='packages'} onClick={()=>{setView('packages');setId(null);setSavedCapacity(null);}}>الباقات</button>{canBookSubscription(me)&&!form&&view==='list'&&!id&&<button type="button" className="primary-action" onClick={()=>setForm({})}>إنشاء اشتراك</button>}</div>}/>
    {labels.resource.status==='error'?<ErrorState message={labels.resource.message} retry={labels.reload}/>:labels.resource.status!=='ready'?<LoadingState/>:form?<SubscriptionForm key={form.old?.id??'new'} me={me} old={form.old} labels={labels.resource.data} onCancel={()=>setForm(null)} onSaved={(sub,capacity)=>{setForm(null);setId(sub.id);setSavedCapacity(capacity??null);list.reload();}}/>:view==='packages'?<Packages me={me} labels={labels.resource.data.packages}/>:id?<><button type="button" className="link" onClick={()=>{setId(null);setSavedCapacity(null);}}>رجوع للقائمة</button>{savedCapacity&&<CapacityWarning capacity={savedCapacity}/>}<DetailLoader key={id} me={me} id={id} labels={labels.resource.data} onChange={old=>{setSavedCapacity(null);setForm({old});}}/></>:<><SubscriptionFilters query={query} labels={labels.resource.data} onApply={setQuery}/>{list.resource.status==='ready'?<SubscriptionList me={me} data={list.resource.data} labels={labels.resource.data} onOpen={newId=>{setSavedCapacity(null);setId(newId);}}/>:list.resource.status==='error'?<ErrorState message={list.resource.message} retry={list.reload}/>:<LoadingState/>}</>}</section>;
}
function DetailLoader({me,id,labels,onChange}:{me:Me;id:string;labels:SubscriptionLabels;onChange:(s:Subscription)=>void}){
  const detail=useResource(id,s=>getSubscription(me,id,s));
  const sub=detail.resource.status==='ready'?detail.resource.data:null;
  const family=useResource(sub&&readFamilyNames(me)?sub.family_id:null,s=>familyNames(me,sub!.family_id,s));
  if(detail.resource.status==='error')return <ErrorState message={detail.resource.message} retry={detail.reload}/>;
  if(!sub)return <LoadingState/>;
  return <><SubscriptionDetail me={me} subscription={sub} labels={labels} family={family.resource.status==='ready'?family.resource.data:null}/><SubscriptionActions me={me} subscription={sub} onChange={()=>onChange(sub)}/></>;
}
