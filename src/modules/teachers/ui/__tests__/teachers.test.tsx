import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_GRANTS } from '../../../../contracts/permissions';
import type { Me, Role } from '../../../../web/api';
import { Teachers } from '../Teachers';
import { getOccurrences, type Teacher, type Profile } from '../client';
const stamp='2026-11-25T12:00:00.000Z',teacher:Teacher={id:'fictional-teacher',user_id:'fictional-user',name:'مدرس تجريبي',gender:'male',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,active:true,updated_at:stamp};
const profile:Profile={teacher,availability:[]};
const me=(role:Role):Me=>({user:{id:'fictional-user',name:'موظف تجريبي',username:'fictional',role,totp_enabled:true,mfa_required:false},permissions:Object.keys(ROLE_GRANTS[role])});
const label=(key:string,label:string)=>({key,label,default_label:label,customized:true});
const labels:Record<string,unknown[]>={teacher_subjects:[label('tajweed','مادة مخصصة تجريبية')],teacher_languages:[label('ar','العربية')],teacher_genders:[label('male','مدرس')],teacher_suspend_reasons:[label('other','سبب مخصص تجريبي')]};
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status});
describe('teachers screen',()=>{
  let host:HTMLDivElement,root:Root,transport:ReturnType<typeof vi.fn<(url:string,init?:RequestInit)=>Promise<Response>>>,conflict:boolean;
  beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);conflict=false;
    transport=vi.fn(async(url:string,init?:RequestInit):Promise<Response>=>{const u=new URL(url,'https://fictional.test');
      if(u.pathname.startsWith('/api/settings/labels/'))return response({labels:labels[u.pathname.split('/').at(-1)??'']??[]});
      if(u.pathname==='/api/teachers')return response({teachers:[teacher]});
      if(u.pathname==='/api/teachers/me'||u.pathname==='/api/teachers/'+teacher.id)return response(profile);
      if(u.pathname.endsWith('/suspend')&&init?.method==='POST')return conflict?response({error:{code:'conflict',message:'fictional-private-conflict'}},409):response({teacher:{...teacher,active:false},availability:[]});
      if(u.pathname==='/api/users')return response({users:[]});
      return response({error:{code:'not_found'}},404);
    });vi.stubGlobal('fetch',transport);
    if(!HTMLDialogElement.prototype.showModal)Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,writable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    if(!HTMLDialogElement.prototype.close)Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,writable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
    vi.spyOn(HTMLDialogElement.prototype,'showModal').mockImplementation(function(this:HTMLDialogElement){this.setAttribute('open','');});
    vi.spyOn(HTMLDialogElement.prototype,'close').mockImplementation(function(this:HTMLDialogElement){this.removeAttribute('open');});
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();});
  const button=(name:string)=>Array.from(host.querySelectorAll('button')).find(b=>b.textContent===name);
  async function click(name:string){const b=button(name);expect(b).toBeDefined();await act(async()=>b!.click());await rerender();}
  // م٤: الشاشة بقت بتاخد حالتها من المسار، فالتست بيمثّل الشل: بيمسك السجل الحالي ويعيد الرندر بعده.
  let rec: string | undefined; let currentRole: Role;
  const el = (role: Role) => <Teachers me={me(role)} record={rec} onOpen={(id) => { rec = id; }} onCreate={() => { rec = 'new'; }} onBack={() => { rec = undefined; }} />;
  async function rerender() { await act(async () => root.render(el(currentRole))); }
  async function render(role:Role){currentRole=role;rec=undefined;await rerender();}
  it('preserves one responsive list table, headings and cell labels',async()=>{await render('sales');const tables=[...host.querySelectorAll('table[aria-label="قائمة المدرسين"]')];expect(tables).toHaveLength(1);const table=tables[0]!;expect(table.parentElement?.classList.contains('mobile-cards')).toBe(true);const heads=[...table.querySelectorAll('th')].map(th=>th.textContent);expect(heads).toEqual(['المدرس','المواد','الحالة','الملف']);expect(table.querySelectorAll('tbody tr').length).toBeGreaterThan(0);for(const row of table.querySelectorAll('tbody tr'))expect([...row.querySelectorAll('td')].map(td=>td.getAttribute('data-label'))).toEqual(heads);});
  it('renders_configured_teacher_subject_labels',async()=>{await render('sales');expect(host.textContent).toContain('مادة مخصصة تجريبية');expect(host.textContent).not.toContain('tajweed');});
  it('renders_configured_suspend_reason_labels',async()=>{await render('owner');await click('فتح الملف');await click('تعليق الطوارئ');expect(host.textContent).toContain('سبب مخصص تجريبي');});
  it('does_not_fetch_payroll_from_teacher_screens',async()=>{await render('owner');await click('فتح الملف');expect(transport.mock.calls.some(c=>c[0].includes('/rates'))).toBe(false);expect(host.textContent).toContain(teacher.name);});
  it('renders_no_teacher_loaders_for_marketing',async()=>{await render('marketing');expect(transport).not.toHaveBeenCalled();expect(host.textContent).toContain('الصفحة مش متاحة');});
  it('renders_own_profile_without_teacher_directory',async()=>{await render('teacher');expect(transport.mock.calls.some(c=>c[0]==='/api/teachers/me')).toBe(true);expect(transport.mock.calls.some(c=>c[0]==='/api/teachers')).toBe(false);expect(button('تعديل الملف')).toBeUndefined();expect(button('إضافة فترة')).toBeDefined();});
  it('coordinator_can_edit_availability_but_not_profile',async()=>{await render('coordinator');await click('فتح الملف');expect(button('إضافة فترة')).toBeDefined();expect(button('تعديل الملف')).toBeUndefined();expect(button('تعليق الطوارئ')).toBeUndefined();});
  it('does_not_load_users_for_admin_profile_editor',async()=>{await render('admin');await click('فتح الملف');await click('تعديل الملف');expect(transport.mock.calls.some(c=>c[0]==='/api/users')).toBe(false);});
  it('does_not_render_raw_teacher_conflict_message',async()=>{conflict=true;await render('owner');await click('فتح الملف');await click('تعليق الطوارئ');const select=host.querySelector<HTMLSelectElement>('dialog select')!,note=host.querySelector<HTMLTextAreaElement>('dialog textarea')!;
    await act(async()=>{select.value='other';select.dispatchEvent(new Event('change',{bubbles:true}));});
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(note,'سبب تجريبي');note.dispatchEvent(new Event('input',{bubbles:true}));});
    await click('تأكيد تعليق الطوارئ');expect(transport.mock.calls.some(c=>c[0].endsWith('/suspend'))).toBe(true);expect(host.textContent).not.toContain('fictional-private-conflict');expect(host.textContent).toContain('البيانات اتغيّرت من وقت ما فتحت الصفحة');
  });
  it('does_not_log_or_persist_teacher_form_data',async()=>{const log=vi.spyOn(console,'log'),storage=vi.spyOn(Storage.prototype,'setItem');await render('owner');await click('فتح الملف');await click('تعديل الملف');expect(log).not.toHaveBeenCalled();expect(storage).not.toHaveBeenCalled();expect(host.textContent).toContain(teacher.name);});
});
describe('teacher occurrence display contract',()=>{
  afterEach(()=>vi.unstubAllGlobals());
  const sig=new AbortController().signal;
  const local=(date:string,start:string,end:string,end_date=date)=>({date,weekday:new Date(date+'T00:00:00.000Z').getUTCDay(),start,end,end_date});
  function mock(date:string,zone:string|null,start:string,end:string,cairoStart:string,cairoEnd:string,clientStart?:string,clientEnd?:string,endDate=date){
    const o={slot_ids:['fictional-slot'],starts_at:start,ends_at:end,teacher:{tz:'Africa/Cairo',...local(date,cairoStart,cairoEnd,endDate)},cairo:local(date,cairoStart,cairoEnd,endDate),client:zone?{tz:zone,...local(date,clientStart!,clientEnd!)}:null};
    vi.stubGlobal('fetch',vi.fn(async (_url:string,_init?:RequestInit):Promise<Response>=>response({teacher_id:teacher.id,active:true,from:date,days:1,client_tz:zone,occurrences:[o]})));
    return getOccurrences(me('owner'),teacher,date,1,zone??'',sig);
  }
  it('renders_cairo_availability_before_and_after_egypt_dst',async()=>{const a=await mock('2026-04-23',null,'2026-04-23T18:00:00.000Z','2026-04-23T19:00:00.000Z','20:00','21:00');const b=await mock('2026-04-24',null,'2026-04-24T17:00:00.000Z','2026-04-24T18:00:00.000Z','20:00','21:00');expect(a[0]?.cairo.start).toBe('20:00');expect(b[0]?.cairo.start).toBe('20:00');expect(a[0]?.starts_at).not.toBe(b[0]?.starts_at);});
  it('renders_new_york_availability_before_and_after_us_dst',async()=>{const a=await mock('2026-03-07','America/New_York','2026-03-07T18:00:00.000Z','2026-03-07T19:00:00.000Z','20:00','21:00','13:00','14:00');const b=await mock('2026-03-08','America/New_York','2026-03-08T18:00:00.000Z','2026-03-08T19:00:00.000Z','20:00','21:00','14:00','15:00');expect(a[0]?.client?.start).toBe('13:00');expect(b[0]?.client?.start).toBe('14:00');});
  it('renders_los_angeles_availability_before_and_after_us_dst',async()=>{const a=await mock('2026-03-07','America/Los_Angeles','2026-03-07T18:00:00.000Z','2026-03-07T19:00:00.000Z','20:00','21:00','10:00','11:00');const b=await mock('2026-03-08','America/Los_Angeles','2026-03-08T18:00:00.000Z','2026-03-08T19:00:00.000Z','20:00','21:00','11:00','12:00');expect(a[0]?.client?.start).toBe('10:00');expect(b[0]?.client?.start).toBe('11:00');});
  it('renders_cross_midnight_availability_with_correct_end_date',async()=>{const a=await mock('2026-11-25',null,'2026-11-25T21:00:00.000Z','2026-11-25T23:00:00.000Z','23:00','01:00',undefined,undefined,'2026-11-26');expect(a[0]?.cairo.end_date).toBe('2026-11-26');});
  it('renders_null_client_timezone_without_inventing_timezone',async()=>{const a=await mock('2026-11-25',null,'2026-11-25T18:00:00.000Z','2026-11-25T19:00:00.000Z','20:00','21:00');expect(a[0]?.client).toBeNull();});
});
