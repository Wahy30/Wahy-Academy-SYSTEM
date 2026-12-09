import { registeredText } from '../../../shared/error-text';
import { phaseRules } from '../../../shared/phase-rules';
import { useCallback, useEffect, useRef, useState } from 'react';
import { errorText, HttpError, type Me } from '../../../web/api';
import type { Teacher } from '../../../shared/teacher-choice';
import { reviewLesson, reviewLessonWrite, UnverifiedLessonWrite, writeLesson } from './client';
import { lessonIntent } from './validation';
import type { Lesson, LessonAction, LessonIntent, LessonWriteResult } from './types';
type Phase='idle'|'pending'|'conflict'|'uncertain'|'reviewing';
type Block={phase:'conflict'|'uncertain';row:Lesson;intent:LessonIntent;replacementId?:string};
const UNCERTAIN=registeredText('result_uncertain')!;
const CONFLICT='البيانات اتغيّرت. لازم تراجع الحصة قبل المحاولة مرة تانية.';
export function useSubscriptionMutation(me:Me,own:Teacher|null){
  const [phase,setPhase]=useState<Phase>('idle'),[message,setMessage]=useState<string|null>(null);
  const lock=useRef<Phase>('idle'),block=useRef<Block|null>(null),mounted=useRef(false),controller=useRef<AbortController|null>(null),consumed=useRef(new Map<string,string>());
  const transition=(next:Phase)=>{lock.current=next;setPhase(next);};
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();controller.current=null;};},[]);
  const run=useCallback(async(row:Lesson,action:LessonAction):Promise<LessonWriteResult|null>=>{
    if(!mounted.current||phaseRules(lock.current).submitDisabled||(consumed.current.get(row.id)??'')>=row.updated_at)return null;
    const abort=new AbortController();controller.current=abort;transition('pending');setMessage(null);
    try{
      const result=await writeLesson(me,row,own,action,abort.signal);
      if(!mounted.current||controller.current!==abort)return null;
      consumed.current.set(row.id,row.updated_at);transition('idle');return result;
    }catch(e){
      if(!mounted.current||controller.current!==abort)return null;
      if(e instanceof HttpError&&e.status>=400&&e.status<500&&(e.status!==409||!!e.safeConflictMessage)){transition('idle');setMessage(errorText(e));return null;}
      const next=e instanceof HttpError&&e.status===409?'conflict':'uncertain';
      block.current={phase:next,row,intent:lessonIntent(action),replacementId:e instanceof UnverifiedLessonWrite?e.replacementId:undefined};
      transition(next);setMessage(next==='conflict'?CONFLICT:UNCERTAIN);return null;
    }finally{if(controller.current===abort)controller.current=null;}
  },[me,own]);
  const review=useCallback(async():Promise<LessonWriteResult|null>=>{
    const b=block.current;if(!mounted.current||!b||lock.current!==b.phase)return null;
    const abort=new AbortController();controller.current=abort;transition('reviewing');setMessage(null);
    try{
      const result=b.phase==='conflict'?{lesson:await reviewLesson(me,b.row,own,abort.signal)}:await reviewLessonWrite(me,b.row,own,b.intent,abort.signal,b.replacementId);
      if(!mounted.current||controller.current!==abort)return null;
      if(b.phase==='uncertain'||result.lesson.updated_at!==b.row.updated_at)consumed.current.set(b.row.id,b.row.updated_at);
      block.current=null;transition('idle');return result;
    }catch{
      if(mounted.current&&controller.current===abort){transition(b.phase);setMessage(b.phase==='conflict'?CONFLICT:UNCERTAIN);}
      return null;
    }finally{if(controller.current===abort)controller.current=null;}
  },[me,own]);
  // `conflict` معناه: السيرفر رفض لأن البيانات اتغيّرت، ومفيش كتابة حصلت. في القواعد المشتركة اسمه
  // `stale` (مقفول + سبب + مراجعة) — مش `uncertain` اللي معناه «مانعرفش». الطور الداخلي بيفضل باسمه
  // لأن الرسالة اللي بتتعرض مرتبطة بيه.
  return {...phaseRules(phase==='conflict'?'stale':phase),run,review,phase,message};
}
