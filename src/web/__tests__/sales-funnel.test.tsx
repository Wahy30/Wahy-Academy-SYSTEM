import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { App } from '../App';
import { canOpenPage } from '../access';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { STAGE_KEYS } from '../../contracts/types';
import type { Me,Role } from '../api';
import { SalesFunnel } from '../../modules/pipeline/ui/SalesFunnel';
import { loadFunnelBoard } from '../../modules/pipeline/ui/funnel-client';
const actor=(role:Role):Me=>({user:{id:'fictional-'+role,name:'تجريبي',username:'fake',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const row={id:'fictional-one',parent_name:'أسرة تجريبية أولى',priority:'hot',stage_key:'qualified',stage_since:'2026-11-20T12:00:00.000Z',next_step_at:'2026-11-25T12:00:00.000Z',assignee_id:'fictional-sales',next_step:'خطوة تجريبية خاصة',cache_pending:false,contact_opt_out:false,out_of_market:false,primary_phone:'FICTIONAL_PRIVATE_PHONE',notes:'FICTIONAL_PRIVATE_NOTE'};
const foreign={...row,id:'fictional-two',parent_name:'أسرة تجريبية ثانية',assignee_id:'fictional-other',next_step:'خطوة لأسرة أخرى'};
const moved={...row,id:'fictional-three',parent_name:'أسرة تجريبية منتقلة',stage_key:'trial_booked',cache_pending:true};
const cursor='2026-11-25T12:00:00.000Z|fictional-one';
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
const column=(cards:unknown[],count:number|null=45,next_cursor:string|null=null)=>({stage_key:'qualified',label:'مؤهل مخصص',count,cards,next_cursor});
const result=(columns:unknown[])=>response({columns});
function backend(url:string,me:Me,columns:unknown[]=[column([row,foreign])]){
  if(url==='/api/auth/me')return response(me);
  if(url.startsWith('/api/pipeline/board?'))return result(columns);
  return response({error:{code:'not_found'}},404);
}
describe('read-only sales funnel',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  const click=async(b:HTMLButtonElement|undefined|null)=>{expect(b).toBeTruthy();await act(async()=>b!.click());};
  const button=(label:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===label);
  it.each(['owner','admin','marketing','sales','coordinator','teacher'] as const)('enforces %s nav, scope and read-only projection',async role=>{
    const me=actor(role),fetch=vi.fn(async(url:string,init?:RequestInit)=>backend(url,me));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<App/>));const nav=Array.from(host.querySelectorAll<HTMLButtonElement>('nav button')).find(b=>b.textContent==='توزيع العملاء حسب المرحلة');
    expect(canOpenPage(me,'funnel')).toBe(role!=='teacher');expect(Boolean(nav)).toBe(role!=='teacher');
    if(role==='teacher'){await act(async()=>root.render(<SalesFunnel me={me}/>));expect(host.textContent).toContain('الصفحة مش متاحة');await expect(loadFunnelBoard(me,new AbortController().signal)).rejects.toMatchObject({status:403});expect(fetch.mock.calls.map(c=>c[0])).toEqual(['/api/auth/me']);return;}
    await click(nav);expect(host.textContent).toContain(row.parent_name);expect(host.textContent?.includes(foreign.parent_name)).toBe(role!=='sales');expect(host.textContent?.includes(row.next_step)).toBe(role!=='marketing');expect(host.textContent?.includes(foreign.next_step)).toBe(role!=='marketing'&&role!=='sales');expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');
    expect(host.querySelector('.funnel-desktop table')).not.toBeNull();expect(Array.from(host.querySelectorAll('th')).some(th=>th.textContent==='الأولوية')).toBe(true);expect(host.querySelectorAll('.funnel-mobile .funnel-card')).toHaveLength(role==='sales'?1:2);
    expect(host.querySelectorAll('.funnel-stage-grid .funnel-stage')).toHaveLength(8);expect(host.querySelectorAll('.funnel-exits .funnel-stage')).toHaveLength(2);expect(host.textContent).toContain('مشترك (مستني الدفع)');
    expect(fetch.mock.calls.every(([url,init])=>init?.method==='GET'&&(url==='/api/auth/me'||url.startsWith('/api/pipeline/board?')))).toBe(true);
  });
  it('refuses missing or forged grants, withholds suspect counts and foreign or ownerless rows',async()=>{
    const me=actor('sales'),fetch=vi.fn(async(url:string)=>backend(url,me,[column([row,foreign,{...row,id:'fictional-unowned',assignee_id:null}])]));vi.stubGlobal('fetch',fetch);const signal=new AbortController().signal;
    for(const denied of [{...actor('owner'),permissions:[]},{...actor('teacher'),permissions:['families.read','families.phones.read']}]){expect(canOpenPage(denied,'funnel')).toBe(false);await act(async()=>root.render(<SalesFunnel me={denied}/>));await expect(loadFunnelBoard(denied,signal)).rejects.toMatchObject({status:403});}expect(fetch).not.toHaveBeenCalled();
    const c=(await loadFunnelBoard(me,signal)).columns[0]!;expect(c.cards.map(r=>r.id)).toEqual([row.id]);expect(c.count).toBeNull();expect(c.next_cursor).toBeNull();expect(c.scopeMismatch).toBe(true);
    const marketing={...actor('marketing'),permissions:[...actor('marketing').permissions,'families.phones.read']};expect((await loadFunnelBoard(marketing,signal)).columns[0]!.cards.every(c=>c.next_step===null)).toBe(true);
  });
  it('keeps server counts, merges cursor pages by ID and filters by authoritative stage',async()=>{
    const me=actor('sales'),fetch=vi.fn(async(url:string)=>{const q=new URL(url,'https://fictional.invalid').searchParams;return q.has('cursor')?result([column([row,moved],45,null)]):result([column([row],45,cursor),{stage_key:'trial_booked',label:'تجربة محجوزة',count:2,cards:[],next_cursor:null}]);});vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<SalesFunnel me={me}/>));const stage=(label:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('.funnel-stage')).find(b=>b.querySelector('span')?.textContent===label);
    expect(stage('مؤهل مخصص')?.querySelector('strong')?.textContent).toBe((45).toLocaleString('ar-EG'));expect(stage('تجربة محجوزة')?.querySelector('strong')?.textContent).toBe((2).toLocaleString('ar-EG'));
    await click(button('عرض المزيد — مؤهل مخصص'));expect(host.querySelectorAll('.funnel-card')).toHaveLength(2);expect(host.textContent).toContain('في انتظار تحديث المرحلة');expect(stage('مؤهل مخصص')?.querySelector('strong')?.textContent).toBe((45).toLocaleString('ar-EG'));expect(stage('تجربة محجوزة')?.querySelector('strong')?.textContent).toBe((2).toLocaleString('ar-EG'));
    await click(stage('تجربة محجوزة'));expect(host.querySelectorAll('.funnel-card')).toHaveLength(1);expect(host.querySelector('.funnel-card')?.textContent).toContain(moved.parent_name);
    const q=new URL(String(fetch.mock.calls[1]?.[0]),'https://fictional.invalid').searchParams;expect(q.get('stage')).toBe('qualified');expect(q.get('cursor')).toBe(cursor);
  });
  it('shows missing numbers and fields as unavailable, preserves explicit zero and canonical fallback labels',async()=>{
    const me=actor('admin'),fetch=vi.fn(async(url:string)=>backend(url,me,[column([{...row,parent_name:null,stage_key:null,stage_since:null,priority:null,next_step:null,next_step_at:null,assignee_id:null,cache_pending:null}],null),{stage_key:'active',count:0,cards:[],next_cursor:null}]));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<SalesFunnel me={me}/>));const counts=Array.from(host.querySelectorAll('.funnel-stage strong')).map(el=>el.textContent);expect(counts[1]).toBe('غير متاح');expect(counts[7]).toBe((0).toLocaleString('ar-EG'));expect(counts[0]).toBe('غير متاح');expect(host.querySelector('.funnel-card')?.textContent).toContain('غير متاح');expect(host.querySelector('.funnel-card')?.textContent).not.toContain('—');
    expect(host.textContent).toContain('محادثة جديدة');expect(host.textContent).toContain('مستمر');expect(Array.from(host.querySelectorAll('th')).some(th=>th.textContent==='الأولوية')).toBe(false);expect(host.querySelector<HTMLDetailsElement>('.funnel-gaps')?.open).toBe(false);expect(host.querySelector<HTMLDetailsElement>('.funnel-card details')?.open).toBe(false);expect(host.querySelector('.funnel-gaps summary')?.textContent).toBe('مؤشرات غير متاحة (٣)');
  });
  it.each([[null,null],['high','unknown'],[null,'high'],['constructor','__proto__']])('hides priority in both layouts when all loaded values are unmapped: %s / %s',async (a,b)=>{
    const me=actor('admin');vi.stubGlobal('fetch',vi.fn(async(url:string)=>backend(url,me,[column([{...row,priority:a},{...foreign,priority:b}])])));
    await act(async()=>root.render(<SalesFunnel me={me}/>));expect(host.querySelectorAll('.funnel-card')).toHaveLength(2);
    expect(Array.from(host.querySelectorAll('.funnel-desktop th,.funnel-mobile dt')).some(el=>el.textContent==='الأولوية')).toBe(false);
  });
  it('restores priority after loading a mapped value and retains it when filtering a different stage',async()=>{
    const me=actor('admin');vi.stubGlobal('fetch',vi.fn(async(url:string)=>new URL(url,'https://fictional.invalid').searchParams.has('cursor')?result([column([{...moved,priority:'warm'}],45,null)]):result([column([{...row,priority:'high'}],45,cursor)])));
    const headings=()=>Array.from(host.querySelectorAll('.funnel-desktop th,.funnel-mobile dt')).filter(el=>el.textContent==='الأولوية');
    await act(async()=>root.render(<SalesFunnel me={me}/>));expect(headings()).toHaveLength(0);await click(button('عرض المزيد — مؤهل مخصص'));expect(headings()).toHaveLength(3);expect(host.textContent).toContain('متوسطة');
    await click(Array.from(host.querySelectorAll<HTMLButtonElement>('.funnel-stage')).find(b=>b.dataset.stage==='qualified'));expect(headings()).toHaveLength(2);expect(host.querySelector('.funnel-card details')?.textContent).toContain('غير متاح');
  });
  it('shows loading, safe error and explicit empty state',async()=>{
    let finish:(r:Response)=>void=()=>{};const pending=new Promise<Response>(r=>{finish=r;});vi.stubGlobal('fetch',vi.fn(async()=>pending));
    await act(async()=>root.render(<SalesFunnel me={actor('owner')}/>));expect(host.textContent).toContain('جاري التحميل');await act(async()=>finish(response({error:{code:'internal',message:'FICTIONAL_SECRET'}},500)));expect(host.textContent).toContain('تعذر تحميل المراحل');expect(host.textContent).not.toContain('FICTIONAL_SECRET');
    vi.stubGlobal('fetch',vi.fn(async()=>result(STAGE_KEYS.map(stage_key=>({stage_key,count:0,cards:[],next_cursor:null})))));await click(host.querySelector<HTMLButtonElement>('.funnel-error button'));expect(host.textContent).toContain('لا توجد أسر في المراحل');expect(host.querySelector('.funnel-card')).toBeNull();
  });
  it('clears prior cards on role change',async()=>{
    const me=actor('owner');vi.stubGlobal('fetch',vi.fn(async(url:string)=>backend(url,me)));await act(async()=>root.render(<SalesFunnel me={me}/>));expect(host.textContent).toContain(foreign.parent_name);
    const sales={...actor('sales'),user:{...actor('sales').user,id:me.user.id}};await act(async()=>root.render(<SalesFunnel me={sales}/>));expect(host.textContent).not.toContain(foreign.parent_name);expect(host.textContent).not.toContain(row.parent_name);
    await act(async()=>root.render(<SalesFunnel me={actor('teacher')}/>));expect(host.querySelector('.funnel-screen')).toBeNull();
  });
});
