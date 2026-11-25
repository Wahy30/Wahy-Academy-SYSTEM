import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, HttpError, type Me } from '../../../web/api';
import type { Teacher } from '../../teachers/ui/client';
import { bookingSnapshot, canChangeSubscription, canOverrideCapacity, reviewBooking, writeSubscription } from './client';
import { bookingPlan } from './validation';
import type { BookingDraft, BookingFamily, BookingPlan, BookingResult, Package, Subscription } from './types';
type Phase='idle'|'pending'|'uncertain'|'rejected'|'reviewing'|'complete';
type ReviewBlock={plan:BookingPlan;before:string[];phase:'uncertain'|'rejected'};
const uncertain='نتيجة العملية غير مؤكدة. راجع اشتراكات الطفل قبل أي محاولة تانية.';
export function useBookingMutation(me:Me){
  const [phase,setPhase]=useState<Phase>('idle'),[message,setMessage]=useState<string|null>(null);
  const lock=useRef<Phase>('idle'),block=useRef<ReviewBlock|null>(null),mounted=useRef(false),controller=useRef<AbortController|null>(null);
  const transition=(p:Phase)=>{lock.current=p;setPhase(p);};
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();controller.current=null;};},[]);
  const run=useCallback(async(d:BookingDraft,f:BookingFamily,t:Teacher,p:Package,old?:Subscription):Promise<BookingResult|null>=>{
    if(!mounted.current||lock.current!=='idle')return null;
    const now=new Date(),plan=bookingPlan(d,f,t,p,canOverrideCapacity(me),old,now);
    if(!plan){setMessage('راجع بيانات الاشتراك والجدول.');return null;}
    const abort=new AbortController();controller.current=abort;transition('pending');setMessage(null);
    let before:string[]|null=null;
    try{
      const snapshot=await bookingSnapshot(me,plan.child_id,abort.signal);
      if(!mounted.current||controller.current!==abort)return null;
      if(snapshot.limitReached){transition('idle');setMessage('قائمة الطفل وصلت لحد النتائج. مش ممكن نتحقق بأمان من العملية.');return null;}
      before=snapshot.rows.map(s=>s.id);
      if(old&&!snapshot.rows.some(s=>s.id===old.id&&s.status==='active'&&s.updated_at===old.updated_at)){transition('idle');setMessage('الاشتراك اتغير. ارجع للتفاصيل وحدّث البيانات.');return null;}
      const result=await writeSubscription(me,d,f,t,p,abort.signal,old,now);
      if(!mounted.current||controller.current!==abort)return null;
      if(before.includes(result.subscription.id))throw new Error('Existing subscription acknowledgement');
      transition('complete');return result;
    }catch(e){
      if(!mounted.current||controller.current!==abort)return null;
      if(before===null){transition('idle');setMessage(errorText(e));return null;}
      const next=e instanceof HttpError&&e.status>=400&&e.status<500?'rejected':'uncertain';
      block.current={plan,before,phase:next};transition(next);setMessage(next==='rejected'?errorText(e):uncertain);return null;
    }finally{if(controller.current===abort)controller.current=null;}
  },[me]);
  const review=useCallback(async():Promise<Subscription|null>=>{
    const b=block.current;if(!mounted.current||!b||lock.current!==b.phase)return null;
    const abort=new AbortController();controller.current=abort;transition('reviewing');setMessage(null);
    try{
      const result=await reviewBooking(me,b.plan,b.before,abort.signal);
      if(!mounted.current||controller.current!==abort)return null;
      if(result.match){block.current=null;transition('complete');return result.match;}
      const unchanged=b.plan.replaces_subscription_id===null||result.rows.some(s=>s.id===b.plan.replaces_subscription_id&&s.status==='active'&&s.updated_at===b.plan.expected_updated_at);
      // Only a known rejection + complete read + no newly seen rows allows another explicit submit.
      if(b.phase==='rejected'&&result.complete&&unchanged&&result.rows.every(s=>b.before.includes(s.id))){block.current=null;transition('idle');setMessage('تمت مراجعة القائمة. ممكن تبدأ محاولة جديدة بعد مراجعة المدخلات.');return null;}
      transition(b.phase);setMessage(uncertain);return null;
    }catch{
      if(mounted.current&&controller.current===abort){transition(b.phase);setMessage(uncertain);}
      return null;
    }finally{if(controller.current===abort)controller.current=null;}
  },[me]);
  return {run,review,phase,message,locked:phase!=='idle',busy:phase==='pending'||phase==='reviewing'};
}
export function SubscriptionActions({me,subscription,onChange}:{me:Me;subscription:Subscription;onChange:()=>void}){
  if(!canChangeSubscription(me,subscription))return null;
  return <section className="card"><h3>إجراءات الاشتراك</h3><button type="button" className="primary-action" onClick={onChange}>تغيير الاشتراك</button><p className="hint">التغيير بيقفل الاشتراك القديم وينشئ اشتراك جديد، من غير تعديل الحصص الماضية.</p></section>;
}
