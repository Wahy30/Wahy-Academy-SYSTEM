import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { App } from '../App';
import { canOpenPage } from '../access';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me,Role } from '../api';
import { FollowUp } from '../../modules/tasks/ui/FollowUp';
import { loadFollowUps } from '../../modules/tasks/ui/client';
const actor=(role:Role):Me=>({user:{id:'fictional-'+role,name:'تجريبي',username:'fake',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const id='01ARZ3NDEKTSV4RRFFQ69G5FAV',other='01ARZ3NDEKTSV4RRFFQ69G5FAW';
const row={id,parent_name:'أسرة تجريبية أولى',stage_key:'qualified',source_key:'referral',next_step:'خطوة تجريبية خاصة',next_step_at:'2026-11-25T12:00:00.000Z',assignee_id:'fictional-sales',lost_reason:'next_step_overdue',primary_phone:'FICTIONAL_PRIVATE_PHONE',email:'FICTIONAL_PRIVATE_EMAIL'};
const second={...row,id:other,parent_name:'أسرة تجريبية ثانية',assignee_id:'fictional-other',lost_reason:'assignee_inactive',next_step:'خطوة لأسرة أخرى'};
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
function backend(url:string,me:Me,rows:unknown[]=[row,second]){
  if(url==='/api/auth/me')return response(me);
  if(url==='/api/families/lost')return response({families:rows});
  if(url==='/api/settings/labels/stages')return response({labels:[{key:'qualified',label:'عميل مؤهل',default_label:'عميل مؤهل',customized:false}]});
  if(url==='/api/settings/labels/sources')return response({labels:[{key:'referral',label:'ترشيح',default_label:'ترشيح',customized:false}]});
  return response({error:{code:'not_found'}},404);
}
describe('family follow-ups pilot',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  it.each(['owner','admin','marketing','sales','coordinator','teacher'] as const)('enforces %s navigation, row scope and field visibility',async role=>{
    const me=actor(role),fetch=vi.fn(async(url:string,init?:RequestInit)=>backend(url,me));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<App/>));const button=Array.from(host.querySelectorAll<HTMLButtonElement>('nav button')).find(b=>b.textContent==='المتابعات اليومية');
    expect(canOpenPage(me,'followup')).toBe(role!=='teacher');expect(Boolean(button)).toBe(role!=='teacher');
    if(role==='teacher'){
      await act(async()=>root.render(<FollowUp me={me} onOpenFamily={vi.fn()}/>));expect(host.textContent).toContain('الصفحة مش متاحة');await expect(loadFollowUps(me,new AbortController().signal)).rejects.toMatchObject({status:403});expect(fetch.mock.calls.map(c=>c[0])).toEqual(['/api/auth/me']);return;
    }
    await act(async()=>button!.click());expect(host.textContent).toContain(row.parent_name);expect(host.textContent?.includes(second.parent_name)).toBe(role!=='sales');expect(host.textContent?.includes(row.next_step)).toBe(role!=='marketing');expect(host.textContent?.includes(second.next_step)).toBe(role!=='marketing'&&role!=='sales');
    expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(host.querySelector('.followup-desktop table')).not.toBeNull();expect(host.querySelectorAll('.followup-mobile .followup-card')).toHaveLength(role==='sales'?1:2);const card=host.querySelector('.followup-card');expect(card?.querySelector('header')?.textContent).toBe(row.parent_name);expect(card?.querySelector<HTMLDetailsElement>('details')?.open).toBe(false);expect(card?.querySelector('details bdi')?.textContent).toBe(id);expect(card?.querySelector('details')?.textContent).toContain(row.assignee_id);expect(host.querySelector('.followup-desktop .followup-truncated-id')?.getAttribute('title')).toBe(id);expect(host.querySelector('.followup-desktop')?.getAttribute('tabindex')).toBe('0');
    expect(fetch.mock.calls.every(([url,init])=>init?.method==='GET'&&['/api/auth/me','/api/families/lost','/api/settings/labels/stages','/api/settings/labels/sources'].includes(url))).toBe(true);
  });
  it('denies missing grants and forged teacher permission, drops foreign and ownerless sales rows before projection',async()=>{
    const fetch=vi.fn(async(url:string)=>backend(url,actor('sales'),[row,second,{...row,id:'fictional-unowned',assignee_id:null}]));vi.stubGlobal('fetch',fetch);const signal=new AbortController().signal;
    const denied={...actor('owner'),permissions:[]},forged={...actor('teacher'),permissions:['families.read','families.phones.read']};
    for(const me of [denied,forged]){expect(canOpenPage(me,'followup')).toBe(false);await act(async()=>root.render(<FollowUp me={me} onOpenFamily={vi.fn()}/>));await expect(loadFollowUps(me,signal)).rejects.toMatchObject({status:403});}expect(fetch).not.toHaveBeenCalled();
    expect((await loadFollowUps(actor('sales'),signal)).map(r=>r.id)).toEqual([id]);const marketing={...actor('marketing'),permissions:[...actor('marketing').permissions,'families.phones.read']};expect((await loadFollowUps(marketing,signal)).every(r=>r.nextStep===null)).toBe(true);
  });
  it('shows missing fields rather than fake zeros, uses server reasons and opens only displayed scoped family',async()=>{
    const me=actor('sales'),open=vi.fn(),fetch=vi.fn(async(url:string)=>backend(url,me,[row,second,{...row,id:'fictional-missing',parent_name:null,stage_key:null,source_key:null,next_step:null,next_step_at:null,lost_reason:null}]));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<FollowUp me={me} onOpenFamily={open}/>));const cards=Array.from(host.querySelectorAll('.followup-card'));expect(cards).toHaveLength(2);expect(cards[1]?.textContent).toContain('غير متاح');expect(cards[1]?.textContent).not.toContain('—');expect(host.textContent).toContain('بعض أسباب المتابعة غير متاحة');
    const select=host.querySelector<HTMLSelectElement>('.followup-screen select')!;await act(async()=>{select.value='next_step_overdue';select.dispatchEvent(new Event('change',{bubbles:true}));});expect(host.querySelectorAll('.followup-card')).toHaveLength(1);
    await act(async()=>host.querySelector<HTMLButtonElement>('.followup-card footer button')!.click());expect(open).toHaveBeenCalledWith(id);expect(fetch.mock.calls.filter(c=>c[0]==='/api/families/lost')).toHaveLength(1);
  });
  it('shows loading, safe error and true empty states',async()=>{
    const me=actor('admin');let finish:(r:Response)=>void=()=>{};const pending=new Promise<Response>(r=>{finish=r;}),fetch=vi.fn(async(url:string)=>url==='/api/families/lost'?pending:backend(url,me));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<FollowUp me={me} onOpenFamily={vi.fn()}/>));expect(host.textContent).toContain('جاري التحميل');await act(async()=>finish(response({error:{code:'internal',message:'FICTIONAL_SECRET'}},500)));expect(host.textContent).toContain('تعذر تحميل المتابعات');expect(host.textContent).not.toContain('FICTIONAL_SECRET');
    vi.stubGlobal('fetch',vi.fn(async(url:string)=>backend(url,me,[])));await act(async()=>host.querySelector<HTMLButtonElement>('.followup-error button')!.click());expect(host.textContent).toContain('لا توجد أسر في القائمة');expect(host.querySelector('.followup-card')).toBeNull();expect(host.querySelector('.followup-metric strong')?.textContent).toBe((0).toLocaleString('ar-EG'));
  });
  it('drops old rows when the role or scope changes',async()=>{
    const me=actor('owner'),fetch=vi.fn(async(url:string)=>backend(url,me));vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<FollowUp me={me} onOpenFamily={vi.fn()}/>));expect(host.textContent).toContain(second.parent_name);
    const sales={...actor('sales'),user:{...actor('sales').user,id:me.user.id}};await act(async()=>root.render(<FollowUp me={sales} onOpenFamily={vi.fn()}/>));expect(host.textContent).not.toContain(second.parent_name);expect(host.textContent).not.toContain(row.parent_name);await act(async()=>root.render(<FollowUp me={actor('teacher')} onOpenFamily={vi.fn()}/>));expect(host.querySelector('.followup-screen')).toBeNull();
  });
});
