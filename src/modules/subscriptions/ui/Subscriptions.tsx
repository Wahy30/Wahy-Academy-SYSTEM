import { useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { useResource } from '../../../web/useResource';
import { ErrorState, LoadingState, PageHeader } from '../../../web/components';
import { familyNames, getSubscription, listSubscriptions, readFamilyNames, readSubscriptions, subscriptionLabels } from './client';
import { defaultSubscriptions } from './validation';
import { SubscriptionFilters, SubscriptionList } from './SubscriptionList';
import { SubscriptionDetail } from './SubscriptionDetail';
import { Packages } from './Packages';
import type { SubscriptionLabels } from './types';
export function Subscriptions({me}:{me:Me}){
  if(!readSubscriptions(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <SubscriptionScreen key={me.user.id+accessKey(me)} me={me}/>;
}
function SubscriptionScreen({me}:{me:Me}){
  const [view,setView]=useState<'list'|'packages'>('list'),[id,setId]=useState<string|null>(null),[query,setQuery]=useState(defaultSubscriptions);
  const labels=useResource('subscription-labels',s=>subscriptionLabels(me,s));
  const list=useResource(view==='list'&&!id?JSON.stringify(query):null,s=>listSubscriptions(me,query,s));
  return <section dir="rtl" className="coordination-subscriptions"><PageHeader title="الاشتراكات" action={<div className="screen-actions"><button type="button" aria-pressed={view==='list'} onClick={()=>{setView('list');setId(null);}}>الاشتراكات</button><button type="button" aria-pressed={view==='packages'} onClick={()=>{setView('packages');setId(null);}}>الباقات</button></div>}/>
    {labels.resource.status==='error'?<ErrorState message={labels.resource.message} retry={labels.reload}/>:labels.resource.status!=='ready'?<LoadingState/>:view==='packages'?<Packages me={me} labels={labels.resource.data.packages}/>:id?<><button type="button" className="link" onClick={()=>setId(null)}>رجوع للقائمة</button><DetailLoader key={id} me={me} id={id} labels={labels.resource.data}/></>:<><SubscriptionFilters query={query} labels={labels.resource.data} onApply={setQuery}/>{list.resource.status==='ready'?<SubscriptionList me={me} data={list.resource.data} labels={labels.resource.data} onOpen={setId}/>:list.resource.status==='error'?<ErrorState message={list.resource.message} retry={list.reload}/>:<LoadingState/>}</>}</section>;
}
function DetailLoader({me,id,labels}:{me:Me;id:string;labels:SubscriptionLabels}){
  const detail=useResource(id,s=>getSubscription(me,id,s));
  const sub=detail.resource.status==='ready'?detail.resource.data:null;
  const family=useResource(sub&&readFamilyNames(me)?sub.family_id:null,s=>familyNames(me,sub!.family_id,s));
  if(detail.resource.status==='error')return <ErrorState message={detail.resource.message} retry={detail.reload}/>;
  if(!sub)return <LoadingState/>;
  return <SubscriptionDetail me={me} subscription={sub} labels={labels} family={family.resource.status==='ready'?family.resource.data:null}/>;
}
