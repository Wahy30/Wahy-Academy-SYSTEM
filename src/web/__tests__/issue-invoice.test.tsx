import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { canOpenPage } from '../access';
import { Navigation } from '../Navigation';
import type { Me,Role } from '../api';
import { IssueInvoice } from '../../modules/billing/ui/invoice/IssueInvoice';
import { policy,saveDraft } from '../../modules/billing/ui/invoice/client';
import { currentPeriod,preview } from '../../modules/billing/ui/invoice/validation';
import type { DraftInput,Facts,Policy } from '../../modules/billing/ui/invoice/types';
import { moneyText } from '../../modules/billing/ui/money';
const family='01ARZ3NDEKTSV4RRFFQ69G5FAV',first='01ARZ3NDEKTSV4RRFFQ69G5FAW',second='01ARZ3NDEKTSV4RRFFQ69G5FAX',third='01ARZ3NDEKTSV4RRFFQ69G5FAY',draft='01ARZ3NDEKTSV4RRFFQ69G5FAZ',invoice='01ARZ3NDEKTSV4RRFFQ69G5FB0';
const actor=(role:Role):Me=>({user:{id:'fictional-'+role,name:'تجريبي',username:'fake',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const capPolicy:Policy={actor_role:'admin',cap_bps:1250,standard_cap_bps:1250};
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const row={id:first,child_id:'fake-child-one',family_id:family,package:{key:'m30_w2'},currency:'USD',agreed_amount:4800,start_date:'2020-01-01',end_date:null,notes:'FICTIONAL_PRIVATE'};
const rows=[row,{...row,id:second,child_id:'fake-child-two',currency:'EGP'},{...row,id:third,child_id:'fake-child-three',agreed_amount:null}];
const detail={family:{id:family,parent_name:'أسرة تجريبية',deleted_at:null,anonymized_at:null,merged_into_id:null},children:[{id:'fake-child-one',name:'طالب تجريبي أول'},{id:'fake-child-two',name:'طالب تجريبي ثان'},{id:'fake-child-three',name:'طالب تجريبي ثالث'}]};
function fake(options:{policyStatus?:number;writeStatus?:number;confirmStatus?:number;uncertainConfirm?:boolean;badDraft?:boolean;holdSave?:Promise<void>}={}){
  let facts:Facts|null=null,confirmed=false;
  return vi.fn(async(url:string,init?:RequestInit)=>{
    const u=new URL(url,'https://fictional.invalid'),method=init?.method;
    if(u.pathname==='/api/billing/invoice-discount-policy'){if(options.policyStatus===0)throw new Error('FICTIONAL_PRIVATE');return options.policyStatus?response({},options.policyStatus):response(capPolicy);}
    if(u.pathname==='/api/families')return response({families:[{id:family,parent_name:detail.family.parent_name}],next_cursor:null});
    if(u.pathname==='/api/families/'+family)return response(detail);
    if(u.pathname==='/api/subscriptions')return response({subscriptions:rows});
    if(u.pathname==='/api/billing/invoice-drafts'&&method==='POST'){
      if(options.holdSave)await options.holdSave;if(options.writeStatus)return response({},options.writeStatus);
      const p=preview(JSON.parse(String(init?.body)) as DraftInput,capPolicy);if(!p.ok)return response({error:{code:'validation'}},400);facts=p.facts;return response({draft_id:draft});
    }
    if(u.pathname==='/api/billing/invoice-drafts/'+draft&&method==='GET')return response(facts?{...facts,...(options.badDraft?{total:facts.total+1}:{}),id:draft,status:confirmed?'confirmed':'draft',version:confirmed?2:1,invoice_id:confirmed?invoice:null,standard_cap_bps:1250,owner_override:0}:null);
    if(u.pathname==='/api/billing/invoice-drafts/'+draft+'/confirm'&&method==='POST'){
      if(options.confirmStatus)return response({error:{code:'conflict',message:'FICTIONAL_PRIVATE'}},options.confirmStatus);confirmed=true;if(options.uncertainConfirm)throw new Error('FICTIONAL_PRIVATE');return response({invoice_id:invoice});
    }
    return response({error:{code:'not_found'}},404);
  });
}
describe('sales invoice pilot',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  const button=(label:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===label)!;
  const click=async(label:string)=>{expect(button(label)).toBeTruthy();await act(async()=>button(label).click());};
  const input=(label:string)=>Array.from(host.querySelectorAll('label')).find(l=>l.textContent===label)?.querySelector('input') as HTMLInputElement;
  const change=async(el:HTMLInputElement,v:string)=>{expect(el).toBeTruthy();await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});};
  const choose=async(index:number)=>{const el=host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[index]!;expect(el).toBeTruthy();await act(async()=>el.click());};
  async function start(fetch= fake()){vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<IssueInvoice me={actor('admin')}/>));await click('اختيار الأسرة');return fetch;}
  async function prepared(fetch=fake()){await start(fetch);await choose(0);await change(input('تاريخ الاستحقاق'),currentPeriod().end);await click('معاينة الفاتورة');return fetch;}
  const posts=(fetch:ReturnType<typeof fake>)=>fetch.mock.calls.filter(c=>c[1]?.method==='POST');
  it.each(['owner','admin','marketing','sales','coordinator','teacher'] as const)('gates invoice navigation for %s',async role=>{
    const me=actor(role),fetch=fake();vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<Navigation me={me} page="home" onNavigate={vi.fn()} onLogout={vi.fn()}/>));expect(Boolean(button('إصدار فاتورة'))).toBe(role==='owner'||role==='admin');expect(canOpenPage(me,'issueInvoice')).toBe(role==='owner'||role==='admin');expect(fetch).not.toHaveBeenCalled();
  });
  it.each(['billing.read','billing.recordPayment'])('denies missing %s before any HTTP operation',async key=>{
    const me=actor('admin');me.permissions=me.permissions.filter(p=>p!==key);const fetch=fake();vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<IssueInvoice me={me}/>));expect(host.querySelector('.invoice-unavailable')).not.toBeNull();expect(canOpenPage(me,'issueInvoice')).toBe(false);
    await expect(policy(me,new AbortController().signal)).rejects.toMatchObject({status:403});await expect(saveDraft(me,{} as DraftInput,capPolicy,new AbortController().signal)).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();
  });
  it.each([403,404,0])('shows unavailable and no invoice form when policy fails (%s)',async status=>{
    const fetch=fake({policyStatus:status});vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<IssueInvoice me={actor('admin')}/>));
    expect(host.querySelector('.invoice-unavailable')).not.toBeNull();expect(host.querySelector('fieldset')).toBeNull();expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(posts(fetch)).toHaveLength(0);expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('uses server cap, refuses mixed currencies, and keeps missing amount blank',async()=>{
    const fetch=await start();expect(host.textContent).toContain('12.50%');await choose(0);expect(input('قيمة البند (USD)').value).toBe('48.00');expect(host.textContent).toContain('من الاشتراك');
    await choose(1);expect(host.textContent).toContain('لا يمكن جمع اشتراكات بعملات مختلفة');expect(host.querySelectorAll('input[type=checkbox]:checked')).toHaveLength(1);
    await choose(2);const amounts=Array.from(host.querySelectorAll('label')).filter(l=>l.textContent==='قيمة البند (USD)').map(l=>l.querySelector('input')!);expect(amounts.map(i=>i.value)).toEqual(['48.00','']);expect(amounts[1]?.placeholder).toBe('غير متاح');await choose(2);
    await change(input('تاريخ الاستحقاق'),currentPeriod().end);await change(input('خصم الفاتورة الإضافي — المبلغ'),'7.00');await click('معاينة الفاتورة');expect(host.textContent).toContain('إجمالي الخصم يتجاوز الحد المسموح');expect(posts(fetch)).toHaveLength(0);
    await change(input('خصم الفاتورة الإضافي — المبلغ'),'6.00');await click('معاينة الفاتورة');expect(button('حفظ كمسودة')).toBeTruthy();
  });
  it('requires separate save and issue, shows exact persisted amounts, rejects duplicate submits and leaves a read-only receipt',async()=>{
    let release!:()=>void;const holdSave=new Promise<void>(resolve=>{release=resolve;}),fetch=fake({holdSave});await prepared(fetch);expect(posts(fetch)).toHaveLength(0);expect(button('تأكيد وإصدار')).toBeUndefined();
    await act(async()=>{button('حفظ كمسودة').click();button('حفظ كمسودة').click();});expect(posts(fetch)).toHaveLength(1);
    await act(async()=>release());expect(button('تأكيد وإصدار')).toBeTruthy();expect(host.textContent).toContain(moneyText(4800,'USD'));expect(host.textContent).toContain(moneyText(0,'USD'));expect(host.textContent).toContain('تاريخ الاستحقاق');expect(host.textContent).toContain('لا يمكن تعديلها');expect(host.textContent).toContain('صافي البند');expect(posts(fetch)).toHaveLength(1);
    await act(async()=>{button('تأكيد وإصدار').click();button('تأكيد وإصدار').click();});expect(posts(fetch)).toHaveLength(2);expect(host.querySelector('.invoice-receipt')).not.toBeNull();expect(host.querySelector('input')).toBeNull();expect(button('تأكيد وإصدار')).toBeUndefined();expect(host.textContent).toContain('ليس إيصال سداد');
  });
  it('does not issue on inconsistent server draft facts',async()=>{
    const fetch=await prepared(fake({badDraft:true}));await click('حفظ كمسودة');expect(host.querySelector('.invoice-unavailable')).not.toBeNull();expect(button('تأكيد وإصدار')).toBeUndefined();expect(posts(fetch)).toHaveLength(1);
  });
  it.each([403,404])('shows unavailable for a missing or denied write route (%s)',async status=>{
    const fetch=await prepared(fake({writeStatus:status}));await click('حفظ كمسودة');expect(host.querySelector('.invoice-unavailable')).not.toBeNull();expect(button('حفظ كمسودة').disabled).toBe(true);expect(posts(fetch)).toHaveLength(1);
  });
  it('shows a safe conflict message for an overlapping period and no success receipt',async()=>{
    const fetch=await prepared(fake({confirmStatus:409}));await click('حفظ كمسودة');await click('تأكيد وإصدار');expect(host.textContent).toContain('فترة متداخلة');expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(host.querySelector('.invoice-receipt')).toBeNull();expect(posts(fetch)).toHaveLength(2);
  });
  it('blocks writes after uncertain confirmation and recovers only by reading saved status',async()=>{
    const fetch=await prepared(fake({uncertainConfirm:true}));await click('حفظ كمسودة');await click('تأكيد وإصدار');expect(host.textContent).toContain('نتيجة العملية غير مؤكدة');expect(button('تأكيد وإصدار').disabled).toBe(true);await click('مراجعة حالة المسودة من الخادم');expect(host.querySelector('.invoice-receipt')).not.toBeNull();expect(posts(fetch)).toHaveLength(2);
  });
  it('keeps Cairo month, exact minor units, aggregate cap and currency rules explicit',()=>{
    expect(currentPeriod(new Date('2026-11-30T22:30:00Z'))).toEqual({start:'2026-12-01',end:'2027-01-01'});
    const p:DraftInput={family_id:family,period_start:'2026-11-01',period_end:'2026-12-01',due_date:'2026-12-01',currency:'USD',discount:{mode:'amount',value:0},lines:[{subscription_id:first,currency:'USD',amount:4800,discount:{mode:'amount',value:600}}]};
    expect(preview(p,capPolicy).ok).toBe(true);expect(preview({...p,discount:{mode:'amount',value:1}},capPolicy).ok).toBe(false);
    expect(preview({...p,lines:[{...p.lines[0]!,currency:'EGP'}]},capPolicy).ok).toBe(false);expect(preview({...p,discount:{mode:'amount',value:-0}},capPolicy).ok).toBe(false);
  });
});
