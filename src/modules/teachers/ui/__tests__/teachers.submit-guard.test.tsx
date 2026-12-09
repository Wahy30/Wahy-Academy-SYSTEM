import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me } from '../../../../web/api';
import { Teachers } from '../Teachers';
import type { TeacherProfile } from '../TeacherProfile';
import type { TeacherForm } from '../TeacherForm';
import { teacherDraft, type Profile, type SlotDraft } from '../validation';
const probe=vi.hoisted(()=>({profile:null as Parameters<typeof TeacherProfile>[0]|null,form:null as Parameters<typeof TeacherForm>[0]|null,run:vi.fn()}));
vi.mock('../../../../web/useMutation',async importOriginal=>{
  const actual=await importOriginal<typeof import('../../../../web/useMutation')>(),{useRef}=await import('react');
  return {...actual,useMutation:()=>{
    const state=actual.useMutation(),latest=useRef(state);latest.current=state;
    const facade=useRef<ReturnType<typeof actual.useMutation>|null>(null);
    if(!facade.current)facade.current={get pending(){return latest.current.pending;},get message(){return latest.current.message;},
      get code(){return latest.current.code;},get uncertain(){return latest.current.uncertain;},get details(){return latest.current.details;},run:<T,>(op:(signal:AbortSignal)=>Promise<T>)=>{probe.run();return latest.current.run(op);},resetAfterReview:()=>latest.current.resetAfterReview()};
    return facade.current;
  }};
});
vi.mock('../TeacherProfile',async importOriginal=>{
  const actual=await importOriginal<typeof import('../TeacherProfile')>();
  return {...actual,TeacherProfile:(props:Parameters<typeof actual.TeacherProfile>[0])=>{useLayoutEffect(()=>{probe.profile=props;},[props]);return <actual.TeacherProfile {...props}/>;}};
});
vi.mock('../TeacherForm',async importOriginal=>{
  const actual=await importOriginal<typeof import('../TeacherForm')>();
  return {...actual,TeacherForm:(props:Parameters<typeof actual.TeacherForm>[0])=>{useLayoutEffect(()=>{probe.form=props;},[props]);return <actual.TeacherForm {...props}/>;}};
});
const stamp='2026-11-25T12:00:00.000Z';
const profile:Profile={teacher:{id:'fictional-teacher',user_id:null,name:'مدرس تجريبي',gender:'male',subjects:[],languages:[],max_weekly_minutes:600,active:true,updated_at:stamp},availability:[{id:'fictional-slot',weekday:0,start_local:'10:00',end_local:'11:00',tz:'Africa/Cairo',updated_at:stamp,span_id:null,ids:['fictional-slot'],broken:false}]};
const me:Me={user:{id:'fictional-owner',name:'موظف تجريبي',username:'fictional',role:'owner',totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS.owner)};
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status});
const range:SlotDraft={weekday:'0',start_local:'12:00',end_local:'13:00',tz:'Africa/Cairo'};
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};}
describe('teacher submit boundary',()=>{
  let host:HTMLDivElement,root:Root,writes:number,reads:number,reviewFails:boolean,writeResponse:()=>Promise<Response>;
  beforeEach(()=>{probe.profile=null;probe.form=null;probe.run.mockClear();writes=0;reads=0;reviewFails=false;writeResponse=async()=>response({error:{code:'internal'}},500);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);
    vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit):Promise<Response>=>{
      if(url.startsWith('/api/settings/labels/'))return response({labels:[]});
      if(url==='/api/users')return response({users:[]});
      if(url.startsWith('/api/teachers')&&init?.method&&init.method!=='GET'){writes++;return writeResponse();}
      if(url.endsWith('/suspensions'))return response([]); // قراءة سجل التعليق مش جزء من عدّاد المراجعة
      if(url.startsWith('/api/teachers/')&&init?.method==='GET'){reads++;return reviewFails?response({error:{code:'internal'}},500):response(profile);}
      if(url.startsWith('/api/teachers'))return response({teachers:[profile.teacher]});
      return response({error:{code:'not_found'}},404);
    }));
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();probe.profile=null;probe.form=null;vi.unstubAllGlobals();});
  const button=(name:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===name);
  async function click(name:string){expect(button(name)).toBeDefined();await act(async()=>button(name)!.click());await rerender();}
  // م٤: الحالة بقت من المسار — التست بيمسك السجل الحالي ويعيد الرندر بعده، زي الشل.
  let rec: string | undefined;
  const el = () => <Teachers me={me} record={rec} onOpen={(id) => { rec = id; }} onCreate={() => { rec = 'new'; }} onBack={() => { rec = undefined; }} />;
  async function rerender(){await act(async()=>root.render(el()));}
  async function open(){rec=undefined;await rerender();await click('فتح الملف');expect(probe.profile).not.toBeNull();}
  async function verifyBlocked(action:(p:Parameters<typeof TeacherProfile>[0])=>void){
    await open();const retained=probe.profile!;await act(async()=>action(retained));
    expect(writes).toBe(1);expect(probe.run).toHaveBeenCalledTimes(1);expect(host.textContent).toContain('مش عارفين لو العملية اتسجلت');
    await act(async()=>action(retained));expect(probe.run).toHaveBeenCalledTimes(1);expect(writes).toBe(1);
    await click('مراجعة البيانات من النظام');expect(reads).toBe(2);expect(button('راجعت البيانات، اسمح بالتعديل')).toBeDefined();
    await act(async()=>action(probe.profile!));expect(probe.run).toHaveBeenCalledTimes(1);
    await click('راجعت البيانات، اسمح بالتعديل');await act(async()=>action(probe.profile!));expect(probe.run).toHaveBeenCalledTimes(2);expect(writes).toBe(2);
  }
  it('teacher_submit_does_not_forward_write_while_uncertain',async()=>verifyBlocked(p=>p.onSave(teacherDraft(profile.teacher),[])));
  it('availability_submit_does_not_forward_write_while_uncertain',async()=>verifyBlocked(p=>p.onSlotSave(range)));
  it('availability_delete_does_not_forward_write_while_uncertain',async()=>verifyBlocked(p=>p.onSlotDelete(profile.availability[0]!)));
  it('suspend_submit_does_not_forward_write_while_uncertain',async()=>verifyBlocked(p=>p.onSuspend('other','سبب تجريبي')));
  it('create_teacher_submit_does_not_forward_write_while_uncertain',async()=>{
    rec=undefined;await rerender();await click('إضافة مدرس');const submit=probe.form!.onSave,draft=teacherDraft(profile.teacher);
    await act(async()=>submit(draft,[]));expect(writes).toBe(1);await act(async()=>submit(draft,[]));expect(probe.run).toHaveBeenCalledTimes(1);expect(writes).toBe(1);
  });
  it('does_not_unlock_teacher_mutation_after_failed_review',async()=>{
    await open();const retained=probe.profile!;await act(async()=>retained.onSlotSave(range));reviewFails=true;await click('مراجعة البيانات من النظام');
    expect(button('راجعت البيانات، اسمح بالتعديل')).toBeUndefined();await act(async()=>retained.onSlotSave(range));expect(probe.run).toHaveBeenCalledTimes(1);expect(writes).toBe(1);
  });
  it('does_not_forward_second_teacher_write_while_first_is_pending',async()=>{
    await open();const d=deferred<Response>();writeResponse=()=>d.promise;const retained=probe.profile!;
    await act(async()=>retained.onSlotSave(range));expect(writes).toBe(1);await act(async()=>retained.onSuspend('other','سبب تجريبي'));expect(probe.run).toHaveBeenCalledTimes(1);expect(writes).toBe(1);
    await act(async()=>d.resolve(response({error:{code:'internal'}},500)));
  });
  it('does_not_unlock_teacher_write_after_malformed_success_ack',async()=>{
    await open();writeResponse=async()=>response({teacher:profile.teacher,availability:profile.availability});const retained=probe.profile!;
    await act(async()=>retained.onSuspend('other','سبب تجريبي'));expect(host.textContent).toContain('مش عارفين لو العملية اتسجلت');await act(async()=>retained.onSuspend('other','سبب تجريبي'));expect(writes).toBe(1);expect(probe.run).toHaveBeenCalledTimes(1);
  });
});
