// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { NameText, ErrorState, LoadingState } from '../../../web/components';
import { useResource } from '../../../web/useResource';
import { bookingFamilies, canBookSubscription } from './client';
import { eligibleFamily } from './validation';
import type { BookingFamily } from './types';
export function FamilyChildPicker({me,familyId,childId,family,disabled,fixed,onFamily,onChild}:{me:Me;familyId:string;childId:string;family:BookingFamily|null;disabled:boolean;fixed:boolean;onFamily:(id:string)=>void;onChild:(id:string)=>void}){
  const [cursor,setCursor]=useState<string|undefined>(undefined);
  const list=useResource(!fixed&&canBookSubscription(me)?JSON.stringify(cursor??null):null,s=>bookingFamilies(me,cursor,s));
  if(!canBookSubscription(me))return null;
  const page=list.resource.status==='ready'?list.resource.data:null;
  return <fieldset disabled={disabled}><legend>الأسرة والطفل</legend>{fixed?<p>الأسرة: <NameText>{family ? (family.parent_name??'بدون اسم') : familyId}</NameText> · الطفل: <NameText>{family?.children.find(c=>c.id===childId)?.name??childId}</NameText></p>:<><label>الأسرة<select value={familyId} onChange={e=>onFamily(e.target.value)}><option value="">اختار الأسرة</option>{familyId&&!page?.families.some(f=>f.id===familyId)&&<option dir="auto" value={familyId}>{family ? (family.parent_name??'بدون اسم') : familyId}</option>}{page?.families.map(f=><option dir="auto" key={f.id} value={f.id}>{f.parent_name??'بدون اسم'} ({f.id})</option>)}</select></label>
    {list.resource.status==='error'?<ErrorState message={list.resource.message} retry={list.reload}/>:list.resource.status!=='ready'?<LoadingState/>:<div className="screen-actions">{cursor&&<button type="button" onClick={()=>setCursor(undefined)}>أول صفحة أسر</button>}{page?.next_cursor&&<button type="button" onClick={()=>setCursor(page.next_cursor!)}>صفحة الأسر التالية</button>}</div>}
    <label>الطفل<select value={childId} disabled={!family||!eligibleFamily(family)} onChange={e=>onChild(e.target.value)}><option value="">اختار الطفل</option>{family?.children.map(c=><option dir="auto" key={c.id} value={c.id}>{c.name} ({c.id})</option>)}</select></label></>}
    {family&&!eligibleFamily(family)&&<ErrorState message="الأسرة غير مؤهلة للاشتراك."/>}</fieldset>;
}
