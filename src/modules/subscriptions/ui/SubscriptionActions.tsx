import { Panel, ActionButton, LOCAL_ACTION, ErrorState, LoadingState, MutationError } from '../../../web/ui';
import { phaseRules } from '../../../shared/phase-rules';
import { registeredText, type UiErrorCode } from '../../../shared/error-text';
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, FORBIDDEN_TEXT, HttpError, type Me } from '../../../web/api';
import type { ErrorDetails } from '../../../shared/error-text';
import type { Teacher } from '../../../shared/teacher-choice';
import { PauseForm } from './PauseForm';
import { ResumeForm } from './ResumeForm';
import { StopForm } from './StopForm';
import { canLifecycle, canLoadRereserve, reviewLifecycle, writeLifecycle, bookingSnapshot, canChangeSubscription, canOverrideCapacity, reviewBooking, writeSubscription } from './client';
import { canBackdateEntry, bookingPlan, lifecycleRequest } from './validation';
import type { LifecycleAction, LifecycleIntent, LifecycleKind, LifecycleResult, SubscriptionLabels, BookingDraft, BookingFamily, BookingPlan, BookingResult, Package, Subscription } from './types';
type Phase='idle'|'pending'|'uncertain'|'rejected'|'reviewing'|'complete';
type ReviewBlock={plan:BookingPlan;before:string[];phase:'uncertain'|'rejected'};
type HookMessage={code?:UiErrorCode;text?:string;detail?:string;details?:ErrorDetails};
// D7 (٩ ديسمبر ٢٠٢٦): `details` المنظمة بتمر مع الخطأ — بيها الواجهة بتبني جملة السبب الأدق
// (أسماء التوقيتين) وتعرضها مرة واحدة بدل النص العام + نص السيرفر تحته.
const errorState=(e:unknown):HookMessage=>{const reason=(e as {reason?:UiErrorCode}).reason;const details=(e as {details?:ErrorDetails}).details;return {code:reason,text:errorText(e),...(details===undefined?{}:{details})};};
const textOf=(m:HookMessage|null):string|null=>m?(m.text??(m.code?registeredText(m.code)??'':'')):null;
export function useBookingMutation(me:Me){
  const [phase,setPhase]=useState<Phase>('idle'),[message,setMessage]=useState<HookMessage|null>(null);
  const lock=useRef<Phase>('idle'),block=useRef<ReviewBlock|null>(null),mounted=useRef(false),controller=useRef<AbortController|null>(null);
  const transition=(p:Phase)=>{lock.current=p;setPhase(p);};
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();controller.current=null;};},[]);
  const run=useCallback(async(d:BookingDraft,f:BookingFamily,t:Teacher,p:Package,old?:Subscription):Promise<BookingResult|null>=>{
    if(!mounted.current||phaseRules(lock.current).submitDisabled)return null;
    const now=new Date(),plan=bookingPlan(d,f,t,p,canOverrideCapacity(me),old,now,canBackdateEntry(me));
    if(!plan){setMessage({code:'form_invalid'});return null;}
    const abort=new AbortController();controller.current=abort;transition('pending');setMessage(null);
    let before:string[]|null=null;
    try{
      const snapshot=await bookingSnapshot(me,plan.child_id,abort.signal);
      if(!mounted.current||controller.current!==abort)return null;
      if(snapshot.limitReached){transition('idle');setMessage({code:'child_list_limit'});return null;}
      before=snapshot.rows.map(s=>s.id);
      if(old&&!snapshot.rows.some(s=>s.id===old.id&&s.status==='active'&&s.updated_at===old.updated_at)){transition('idle');setMessage({code:'subscription_changed'});return null;}
      const result=await writeSubscription(me,d,f,t,p,abort.signal,old,now);
      if(!mounted.current||controller.current!==abort)return null;
      if(before.includes(result.subscription.id))throw new Error('Existing subscription acknowledgement');
      transition('complete');return result;
    }catch(e){
      if(!mounted.current||controller.current!==abort)return null;
      if(before===null){transition('idle');setMessage(errorState(e));return null;}
      if(e instanceof HttpError&&e.status===409&&e.safeConflictMessage){transition('idle');setMessage(errorState(e));return null;} // رفض معروف السبب: مفيش كتابة حصلت، الزرار يفضل شغال
      const next=e instanceof HttpError&&e.status>=400&&e.status<500?'rejected':'uncertain';
      block.current={plan,before,phase:next};transition(next);setMessage(next==='rejected'?errorState(e):{code:'result_uncertain'});return null;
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
      if(b.phase==='rejected'&&result.complete&&unchanged&&result.rows.every(s=>b.before.includes(s.id))){block.current=null;transition('idle');setMessage({code:'review_done_list'});return null;}
      // مراجعة ماوصلتش لقرار (صف جديد / نسخة اتغيّرت / قراءة ناقصة) = مش عارفين، مش «مرفوض».
      transition('uncertain');setMessage({code:'result_uncertain'});return null;
    }catch{
      if(mounted.current&&controller.current===abort){transition('uncertain');setMessage({code:'result_uncertain'});}
      return null;
    }finally{if(controller.current===abort)controller.current=null;}
  },[me]);
  return {...phaseRules(phase),run,review,phase,message:textOf(message),error:message};
}

type LifecycleBlock={row:Subscription;intent:LifecycleIntent;phase:'uncertain'|'rejected'};
export function useLifecycleMutation(me:Me){
  const [phase,setPhase]=useState<Phase>('idle'),[message,setMessage]=useState<HookMessage|null>(null);
  const lock=useRef<Phase>('idle'),block=useRef<LifecycleBlock|null>(null),mounted=useRef(false),controller=useRef<AbortController|null>(null);
  const transition=(p:Phase)=>{lock.current=p;setPhase(p);};
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();controller.current=null;};},[]);
  const run=useCallback(async(row:Subscription,action:LifecycleAction,teacher?:Teacher):Promise<LifecycleResult|null>=>{
    if(!mounted.current||phaseRules(lock.current).submitDisabled)return null;
    if(!canLifecycle(me,row,action.kind)||(action.kind==='rereserve'&&!canLoadRereserve(me,row))){setMessage({code:'forbidden'});return null;}
    const now=new Date(),request=lifecycleRequest(row,action,canOverrideCapacity(me),teacher,now);
    if(!request){setMessage({code:'subscription_invalid'});return null;}
    const abort=new AbortController();controller.current=abort;transition('pending');setMessage(null);
    try{
      const result=await writeLifecycle(me,row,action,abort.signal,teacher,now);
      if(!mounted.current||controller.current!==abort)return null;
      transition('complete');return result;
    }catch(e){
      if(!mounted.current||controller.current!==abort)return null;
      const next=e instanceof HttpError&&e.status>=400&&e.status<500?'rejected':'uncertain';
      // Store only immutable identifying fields and the note-free intent, never the submitted note.
      const safeRow={...row};delete safeRow.pause_note;delete safeRow.stop_note;
      block.current={row:safeRow,intent:request.intent,phase:next};transition(next);setMessage(next==='rejected'?errorState(e):{code:'result_uncertain'});return null;
    }finally{if(controller.current===abort)controller.current=null;}
  },[me]);
  const review=useCallback(async():Promise<LifecycleResult|null>=>{
    const b=block.current;if(!mounted.current||!b||lock.current!==b.phase)return null;
    const abort=new AbortController();controller.current=abort;transition('reviewing');setMessage(null);
    try{
      const result=await reviewLifecycle(me,b.row,b.intent,abort.signal);
      if(!mounted.current||controller.current!==abort)return null;
      if(result.match){block.current=null;transition('complete');return {subscription:result.match};}
      if(b.phase==='rejected'&&result.unchanged){block.current=null;transition('idle');setMessage({code:'review_done_lifecycle'});return null;}
      // مراجعة ماوصلتش لقرار (صف جديد / نسخة اتغيّرت / قراءة ناقصة) = مش عارفين، مش «مرفوض».
      transition('uncertain');setMessage({code:'result_uncertain'});return null;
    }catch{
      if(mounted.current&&controller.current===abort){transition('uncertain');setMessage({code:'result_uncertain'});}
      return null;
    }finally{if(controller.current===abort)controller.current=null;}
  },[me]);
  return {...phaseRules(phase),run,review,phase,message:textOf(message),error:message};
}
const lifecycleOptions=[['pause','إيقاف مؤقت'],['resume','رجوع من الإيقاف المؤقت'],['rereserve','إعادة حجز المكان'],['stop','إيقاف نهائي']] as const;
export function SubscriptionActions({me,subscription,onChange,onLifecycle}:{me:Me;subscription:Subscription;onChange:()=>void;onLifecycle?:(kind:LifecycleKind)=>void}){
  const change=canChangeSubscription(me,subscription),choices=lifecycleOptions.filter(([kind])=>canLifecycle(me,subscription,kind));
  if(!change&&!choices.length)return null;
  return <Panel><h3>إجراءات الاشتراك</h3><div className="screen-actions">{change&&<ActionButton shape="legacy" reasonVisible={false} className="primary-action" label={<>تغيير الاشتراك</>} onClick={onChange} />}{onLifecycle&&choices.map(([kind,label])=><ActionButton shape="legacy" reasonVisible={false} key={kind} onClick={()=>onLifecycle(kind)} label={<>{label}</>} />)}</div>{change&&<p className="hint">التغيير بيقفل الاشتراك القديم وينشئ اشتراك جديد، من غير تعديل الحصص الماضية.</p>}</Panel>;
}
export function LifecycleEditor({me,subscription,kind,labels,onCancel,onSaved}:{me:Me;subscription:Subscription;kind:LifecycleKind;labels:SubscriptionLabels;onCancel:()=>void;onSaved:(r:LifecycleResult)=>void}){
  const mutation=useLifecycleMutation(me);
  if(!canLifecycle(me,subscription,kind))return <><ErrorState message="الإجراء ده مش متاح لحسابك أو لحالة الاشتراك دلوقتي. راجع حالة الاشتراك، ولو سليمة كلّم المالك."/><ActionButton shape="legacy" reasonVisible={false} onClick={onCancel} label={<>رجوع</>} /></>;
  async function submit(a:LifecycleAction,t?:Teacher){if(a.kind!==kind||!canLifecycle(me,subscription,kind))return;const result=await mutation.run(subscription,a,t);if(result)onSaved(result);}
  async function review(){const result=await mutation.review();if(result)onSaved(result);}
  const props={locked:mutation.submitDisabled,busy:mutation.busy,onCancel,onSubmit:(a:LifecycleAction,t?:Teacher)=>void submit(a,t)};
  return <Panel><h3>{lifecycleOptions.find(([k])=>k===kind)?.[1]}</h3>
    {kind==='pause'?<PauseForm {...props}/>:kind==='stop'?<StopForm {...props} labels={labels}/>:<ResumeForm {...props} me={me} subscription={subscription} labels={labels}/>}
    <MutationError state={mutation.error}/> {mutation.busy&&<LoadingState/>}
    {mutation.showReview&&<ActionButton shape="legacy" reasonVisible={false} label="مراجعة الاشتراك من النظام" action={LOCAL_ACTION} onClick={()=>void review()} />}</Panel>;
}
