import { ActionButton, LOCAL_ACTION } from '../../../web/actions/ActionButton';
import { phaseRules } from '../../../shared/phase-rules';
import { registeredText, type UiErrorCode } from '../../../shared/error-text';
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, FORBIDDEN_TEXT, HttpError, type Me } from '../../../web/api';
import { ErrorState, LoadingState, MutationError, StatusBadge } from '../../../web/components';
import { formatInstant } from '../../../web/format';
import { useDirectory } from '../../../web/directory';
import type { Teacher } from '../../teachers/ui/client';
import { canLoadConflictTeachers, canResolveConflict, readConflicts, reviewConflict, writeConflict } from './client';
import { conflictRequest, parseConflict } from './validation';
import { conflictReasons, conflictResolutions, conflictStatuses } from './ConflictList';
import { ConflictResolutionForm, resolutionActions, type ResolutionKind } from './ConflictResolutionForm';
import { TimeSide } from './TimeSide';
import { usePanelHistory } from '../../../web/use-panel-history';
import { useConfirm } from '../../../web/dialog';
import type { ConflictAction, ConflictIntent, ConflictResult, ConflictSubscription, LessonConflict } from './types';
import { conflictTones } from './ConflictList';
import { LinkButton } from '../../../web/actions';
// ٨ ديسمبر ٢٠٢٦: الرفض المعروف بقى طور باسمه (`rejected`) بدل boolean مخبّي جوّه `uncertain`.
type Phase='idle'|'pending'|'rejected'|'uncertain'|'reviewing'|'complete';
type HookMessage={code?:UiErrorCode;text?:string;detail?:string};
const errorState=(e:unknown):HookMessage=>{const reason=(e as {reason?:UiErrorCode}).reason;return {code:reason,text:errorText(e)};};
const textOf=(m:HookMessage|null):string|null=>m?(m.text??(m.code?registeredText(m.code)??'':'')):null;
export function useConflictMutation(me:Me){
  const [phase,setPhase]=useState<Phase>('idle'),[message,setMessage]=useState<HookMessage|null>(null);
  const lock=useRef<Phase>('idle'),block=useRef<{row:LessonConflict;intent:ConflictIntent;rejected:boolean}|null>(null),mounted=useRef(false),controller=useRef<AbortController|null>(null);
  const transition=(p:Phase)=>{lock.current=p;setPhase(p);};
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();controller.current=null;};},[]);
  const run=useCallback(async(row:LessonConflict,a:ConflictAction,sub?:ConflictSubscription,teachers:readonly Teacher[]=[]):Promise<ConflictResult|null>=>{
    if(!mounted.current||phaseRules(lock.current).submitDisabled)return null;
    if(!canResolveConflict(me,row)||(a.action==='makeup'&&a.teacher_id!==undefined&&!canLoadConflictTeachers(me,row))){setMessage({code:'forbidden'});return null;}
    const now=new Date(),request=conflictRequest(row,a,sub,teachers,now);
    if(!request){setMessage({code:'conflict_invalid'});return null;}
    let safeRow:LessonConflict;try{safeRow=parseConflict(row);}catch{setMessage({code:'conflict_data_invalid'});return null;}
    const abort=new AbortController();controller.current=abort;transition('pending');setMessage(null);
    try{
      const result=await writeConflict(me,row,a,abort.signal,sub,teachers,now);
      if(!mounted.current||controller.current!==abort)return null;
      transition('complete');return result;
    }catch(e){
      if(!mounted.current||controller.current!==abort)return null;
      // Retain no submitted note or raw exception. Only known HTTP rejection may unlock after unchanged read.
      const rejected=e instanceof HttpError&&e.status>=400&&e.status<500;
      block.current={row:safeRow,intent:request.intent,rejected};transition(rejected?'rejected':'uncertain');setMessage(rejected?errorState(e):{code:'result_uncertain'});return null;
    }finally{if(controller.current===abort)controller.current=null;}
  },[me]);
  const review=useCallback(async():Promise<ConflictResult|null>=>{
    const b=block.current;if(!mounted.current||!b||lock.current!==(b.rejected?'rejected':'uncertain'))return null;
    const abort=new AbortController();controller.current=abort;transition('reviewing');setMessage(null);
    try{
      const result=await reviewConflict(me,b.row,b.intent,abort.signal);
      if(!mounted.current||controller.current!==abort)return null;
      if(result.match){block.current=null;transition('complete');return result.match;}
      if(b.rejected&&result.unchanged){block.current=null;transition('idle');setMessage({code:'review_done_conflict'});return null;}
      transition('uncertain');setMessage({code:'result_uncertain'});return null;
    }catch{
      if(mounted.current&&controller.current===abort){transition('uncertain');setMessage({code:'result_uncertain'});}return null;
    }finally{if(controller.current===abort)controller.current=null;}
  },[me]);
  return {...phaseRules(phase),run,review,phase,message:textOf(message),error:message};
}
export function ConflictDetail({me,conflict:c,onBack,onSaved}:{me:Me;conflict:LessonConflict;onBack:()=>void;onSaved:(r:ConflictResult)=>void}){
  // 8 ديسمبر 2026: محرر حل التعارض بيدخل الهيستوري — الرجوع بيقفله ويفضل على التفاصيل،
  // ولو فيه تعديل مش محفوظ بيسأل قبل ما يضيّعه.
  const [formDirty,setFormDirty]=useState(false);
  const {ask,node:dialogNode}=useConfirm();
  const kindPanel=usePanelHistory<string>(()=>{setKind(null);setFormDirty(false);},{isDirty:()=>formDirty,onBlocked:()=>{void askDiscard();}});
  async function askDiscard(){if(await ask({title:'فيه تعديل مش محفوظ',body:'لو رجعت دلوقتي، اللي كتبته في حل التعارض هيتلغي.',confirmLabel:'سيب التعديل'}))kindPanel.closePanel();}
  const [kind,setKind]=useState<ResolutionKind|null>(null),mutation=useConflictMutation(me),dir=useDirectory(me,[]);
  if(!readConflicts(me))return null;
  const teacherName=dir.teacher(c.teacher_id);
  const allowed=canResolveConflict(me,c);
  async function submit(a:ConflictAction,sub?:ConflictSubscription,teachers?:readonly Teacher[]){if(!allowed||a.action!==kind)return;const result=await mutation.run(c,a,sub,teachers);if(result)onSaved(result);}
  async function review(){const result=await mutation.review();if(result)onSaved(result);}
  return <section className="card">{dialogNode}<LinkButton type="button" disabled={mutation.busy} onClick={onBack}>رجوع للتضاربات</LinkButton><h3>تفاصيل التضارب</h3><dl className="sub-details">
    <dt>الاشتراك</dt><dd data-id={c.subscription_id}>اشتراك مسجل (الرقم الداخلي مخفي)</dd><dt>المدرس</dt><dd data-id={c.teacher_id}>{teacherName?<bdi dir="auto">{teacherName}</bdi>:<span className="muted">اسم المدرس مش متاح</span>}</dd><dt>الموعد الأصلي (القاهرة)</dt><dd><TimeSide side={c.cairo}/></dd><dt>المدة بالدقائق</dt><dd>{c.duration_min}</dd><dt>السبب</dt><dd>{conflictReasons[c.reason_key]}</dd><dt>الحالة</dt><dd><StatusBadge tone={conflictTones[c.status]}>{conflictStatuses[c.status]}</StatusBadge></dd><dt>تاريخ الحل</dt><dd>{formatInstant(c.resolved_at,undefined,'لسه ما اتحلتش')}</dd><dt>طريقة الحل</dt><dd>{c.resolution_key?conflictResolutions[c.resolution_key]:'لسه ما اتحلتش'}</dd>{c.resolved_lesson_id&&<><dt>الحصة الناتجة</dt><dd data-id={c.resolved_lesson_id}>تم إنشاء حصة بديلة</dd></>}</dl>
    {allowed&&!kind&&<div className="screen-actions">{resolutionActions.map(([k,label])=><button type="button" key={k} disabled={mutation.submitDisabled} onClick={()=>{setKind(k);kindPanel.openPanel(k);}}>{label}</button>)}</div>}
    {allowed&&kindPanel.open!==null&&kind&&<ConflictResolutionForm key={kind} me={me} conflict={c} kind={kind} locked={mutation.submitDisabled} busy={mutation.busy} onSubmit={(a,s,t)=>void submit(a,s,t)} onCancel={()=>{kindPanel.closePanel();setKind(null);}} onDirtyChange={setFormDirty}/>}
    <MutationError state={mutation.error}/> {mutation.busy&&<LoadingState/>}
    {mutation.showReview&&<ActionButton shape="legacy" reasonVisible={false} label="مراجعة التضارب من النظام" action={LOCAL_ACTION} onClick={()=>void review()} />}</section>;
}
