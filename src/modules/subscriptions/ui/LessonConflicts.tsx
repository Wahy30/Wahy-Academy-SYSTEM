import { useState } from 'react';
import type { Me } from '../../../web/api';
import { accessKey } from '../../../web/access';
import { ErrorState, LoadingState } from '../../../web/ui/components';
import { useResource } from '../../../web/useResource';
import { listConflicts, readConflicts } from './client';
import { defaultConflicts } from './validation';
import { ConflictFilters, ConflictList } from './ConflictList';
import { ConflictDetail } from './ConflictDetail';
import type { LessonConflict } from './types';
export function LessonConflicts({me,onDetailOpen}:{me:Me;onDetailOpen?:(open:boolean)=>void}){
  if(!readConflicts(me))return <p role="alert">الصفحة مش متاحة لحسابك.</p>;
  return <ConflictScreen key={me.user.id+accessKey(me)} me={me} onDetailOpen={onDetailOpen}/>;
}
function ConflictScreen({me,onDetailOpen}:{me:Me;onDetailOpen?:(open:boolean)=>void}){
  const [query,setQuery]=useState(defaultConflicts),[selected,setSelected]=useState<LessonConflict|null>(null);
  const list=useResource(selected?null:JSON.stringify(query),s=>listConflicts(me,query,s));
  if(selected)return <ConflictDetail key={selected.id+':'+selected.updated_at+':'+selected.status} me={me} conflict={selected} onBack={()=>{setSelected(null);onDetailOpen?.(false);list.reload();}} onSaved={r=>{setSelected(r.conflict);list.reload();}}/>;
  return <section><h3>تضاربات الحصص</h3><ConflictFilters key={JSON.stringify(query)} query={query} onApply={q=>{setQuery(q);list.reload();}}/>{list.resource.status==='ready'?<ConflictList data={list.resource.data} onOpen={c=>{setSelected(c);onDetailOpen?.(true);}}/>:list.resource.status==='error'?<ErrorState code={list.resource.code} read network={list.resource.network} retry={list.reload}/>:<LoadingState/>}</section>;
}
