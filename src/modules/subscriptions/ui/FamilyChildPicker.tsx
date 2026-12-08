// proposed by engineer, ChatGPT and Gemini; owners have NOT seen it
import { useState } from 'react';
import type { Me } from '../../../web/api';
import { NameText, ErrorState, LoadingState } from '../../../web/components';
import { useResource } from '../../../web/useResource';
import { bookingFamilies, canBookSubscription } from './client';
import { eligibleFamily } from './validation';
import type { BookingFamily } from './types';
import { Pager } from '../../../web/control-panel/Pager';
export function FamilyChildPicker({me,familyId,childId,family,disabled,fixed,onFamily,onChild}:{me:Me;familyId:string;childId:string;family:BookingFamily|null;disabled:boolean;fixed:boolean;onFamily:(id:string)=>void;onChild:(id:string)=>void}){
  const [cursor,setCursor]=useState<string|undefined>(undefined);
  const list=useResource(!fixed&&canBookSubscription(me)?JSON.stringify(cursor??null):null,s=>bookingFamilies(me,cursor,s));
  if(!canBookSubscription(me))return null;
  const page=list.resource.status==='ready'?list.resource.data:null;
  return <fieldset disabled={disabled}><legend>الأسرة والطفل</legend>{fixed?<p>الأسرة: <NameText>{family ? (family.parent_name??'أسرة بدون اسم') : familyId}</NameText> · الطفل: <NameText>{family?.children.find(c=>c.id===childId)?.name??childId}</NameText></p>:<><label>الأسرة<select value={familyId} onChange={e=>onFamily(e.target.value)}><option value="">اختار الأسرة</option>{familyId&&!page?.families.some(f=>f.id===familyId)&&<option dir="auto" value={familyId}>{family ? (family.parent_name??'أسرة بدون اسم') : familyId}</option>}{page?.families.map(f=><option dir="auto" key={f.id} value={f.id}>{f.parent_name??'أسرة بدون اسم'}</option>)}</select></label>
    {list.resource.status==='error'?<ErrorState code={list.resource.code} read network={list.resource.network} retry={list.reload}/>:list.resource.status!=='ready'?<LoadingState/>:<Pager label="صفحة الأسر" canPrev={!!cursor} canNext={!!page?.next_cursor} onPrev={()=>setCursor(undefined)} onNext={()=>{const next=page?.next_cursor;if(next)setCursor(next);}} />}
    <label>الطفل<select value={childId} disabled={!family||!eligibleFamily(family)} onChange={e=>onChild(e.target.value)}><option value="">اختار الطفل</option>{family?.children.map(c=><option dir="auto" key={c.id} value={c.id}>{c.name}</option>)}</select></label></>}
    {family&&!eligibleFamily(family)&&<ErrorState message="الأسرة غير مؤهلة للاشتراك."/>}</fieldset>;
}
