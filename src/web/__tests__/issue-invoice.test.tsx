import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { canOpenPage } from '../access';
import { SECTIONS, visibleItems } from '../shell/sections';
import type { Me,Role } from '../api';
import { IssueInvoice } from '../../modules/billing/ui/invoice/IssueInvoice';
import { PageTitleProvider } from '../page-title';
import { policy,saveDraft,confirmDraft,reviseDraft } from '../../modules/billing/ui/invoice/client';
import { currentPeriod,defaultDueDate,todayDate,preview,decimalMinor,confirmationProblem } from '../../modules/billing/ui/invoice/validation';
import type { DraftInput,DraftView,Facts,Policy } from '../../modules/billing/ui/invoice/types';
import { moneyText } from '../../modules/billing/ui/money';
import { ERROR_CODE_TEXT } from '../../shared/error-text';
import { pickDay } from './date-picker-helpers';
const dmyv=(iso:string)=>iso.split('-').reverse().join('/');
const labelInput=(root:HTMLElement,label:string)=>Array.from(root.querySelectorAll('label')).find(l=>l.textContent?.replace(/\s*\*$/,'')===label)?.control as HTMLInputElement;
const family='01ARZ3NDEKTSV4RRFFQ69G5FAV',first='01ARZ3NDEKTSV4RRFFQ69G5FAW',second='01ARZ3NDEKTSV4RRFFQ69G5FAX',third='01ARZ3NDEKTSV4RRFFQ69G5FAY',draft='01ARZ3NDEKTSV4RRFFQ69G5FAZ',invoice='01ARZ3NDEKTSV4RRFFQ69G5FB0',revised='01ARZ3NDEKTSV4RRFFQ69G5FB3';
const actor=(role:Role):Me=>({user:{id:'fictional-'+role,name:'تجريبي',username:'fake',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const uuid1='12345678-1234-4234-8234-123456789abc',uuid2='12345678-1234-4234-8234-123456789abd';
const capPolicy:Policy={actor_role:'admin',cap_bps:1250,standard_cap_bps:1250};
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const row={id:first,child_id:'fake-child-one',family_id:family,package:{key:'m30_w2'},currency:'USD',agreed_amount:4800,start_date:'2020-01-01',end_date:null,notes:'FICTIONAL_PRIVATE'};
const rows=[row,{...row,id:second,child_id:'fake-child-two',currency:'EGP'},{...row,id:third,child_id:'fake-child-three',agreed_amount:null}];
const detail={family:{id:family,parent_name:'أسرة تجريبية',deleted_at:null,anonymized_at:null,merged_into_id:null},children:[{id:'fake-child-one',name:'طالب تجريبي أول'},{id:'fake-child-two',name:'طالب تجريبي ثان'},{id:'fake-child-three',name:'طالب تجريبي ثالث'}]};
function fake(options:{badFamilyId?:boolean;policyStatus?:number;writeStatus?:number;confirmStatus?:number;uncertainConfirm?:boolean;badDraft?:boolean;holdSave?:Promise<void>;ownerOverride?:boolean;confirmCap?:number;uncertainSave?:boolean;writeMessage?:string;confirmMessage?:string;confirmCode?:string;policy?:Policy;forbiddenDraftId?:string;confirmedInitially?:boolean;seedDraft?:{id:string;input:DraftInput};terms?:string;locked?:boolean;lockedMonths?:string[];settingsStatus?:number;periodStatus?:number}={}){
  let facts:Facts|null=null,confirmed=!!options.confirmedInitially,policyCalls=0,saveCalls=0,revisedFacts:Facts|null=null,revisedConfirmed=false;
  return vi.fn(async(url:string,init?:RequestInit)=>{
    const u=new URL(url,'https://fictional.invalid'),method=init?.method;
    if(u.pathname==='/api/settings/academy'){if(options.settingsStatus)return response({error:{code:'not_found'}},options.settingsStatus);return response({name:'أكاديمية تجريبية',name_en:'Test Academy',logo_url:'/logo.png',whatsapp:'',email:'',website:'',address:'',payment_details:'',invoice_notes:options.terms??''});}
    if(u.pathname.startsWith('/api/billing/ledger/periods/')){if(options.periodStatus)return response({error:{code:'internal',message:'FICTIONAL_PRIVATE'}},options.periodStatus);const m=u.pathname.split('/').pop()!;return response({period:m,version:1,locked:options.lockedMonths?options.lockedMonths.includes(m):!!options.locked});}
    if(u.pathname==='/api/billing/invoice-discount-policy'){if(options.policyStatus===0)throw new Error('FICTIONAL_PRIVATE');policyCalls++;return options.policyStatus?response(options.policyStatus===409?{error:{code:'conflict',message:'invalid invoice discount cap'}}:{},options.policyStatus):response(policyCalls>1&&options.confirmCap!==undefined?{...capPolicy,cap_bps:options.confirmCap,standard_cap_bps:options.confirmCap}:options.policy??capPolicy);}
    if(u.pathname==='/api/families')return response({families:[...(options.badFamilyId?[{id:'01M9PORTALTESTQA0000000001',parent_name:'QA Portal Test'}]:[]),{id:family,parent_name:detail.family.parent_name}],next_cursor:null});
    if(u.pathname==='/api/families/'+family)return response(detail);
    if(u.pathname==='/api/subscriptions')return response({subscriptions:rows});
    if(u.pathname==='/api/billing/invoice-drafts'&&method==='POST'){
      if(options.holdSave)await options.holdSave;if(options.writeStatus)return response({error:{code:options.writeStatus===409?'conflict':'validation',message:options.writeMessage??'invoice draft replay differs'}},options.writeStatus);
      const {idempotency_key,...input}=JSON.parse(String(init?.body));if(typeof idempotency_key!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotency_key))return response({error:{code:'validation'}},400);
      const p=preview(input as DraftInput,capPolicy);if(!p.ok)return response({error:{code:'validation'}},400);facts=p.facts;if(options.uncertainSave&&++saveCalls===1)throw new Error('FICTIONAL_PRIVATE');return response({draft_id:draft});
    }
    if(options.forbiddenDraftId&&u.pathname==='/api/billing/invoice-drafts/'+options.forbiddenDraftId&&method==='GET')return response({error:{code:'forbidden',message:'صلاحيتك مش بتكفي'}},403);
    if(options.seedDraft&&u.pathname==='/api/billing/invoice-drafts/'+options.seedDraft.id+'/revise'&&method==='POST'){
      const {draft:input,reason_code}=JSON.parse(String(init?.body));if(typeof reason_code!=='string')return response({error:{code:'validation'}},400);
      const p=preview(input as DraftInput,capPolicy);if(!p.ok)return response({error:{code:'validation'}},400);revisedFacts=p.facts;return response({draft_id:revised});
    }
    if(revisedFacts&&u.pathname==='/api/billing/invoice-drafts/'+revised&&method==='GET')return response({...revisedFacts,id:revised,status:revisedConfirmed?'confirmed':'draft',version:revisedConfirmed?2:1,invoice_id:revisedConfirmed?invoice:null,standard_cap_bps:1250,owner_override:0});
    if(revisedFacts&&u.pathname==='/api/billing/invoice-drafts/'+revised+'/confirm'&&method==='POST'){if(revisedConfirmed)return response({invoice_id:invoice});revisedConfirmed=true;return response({invoice_id:invoice});}
    if(options.seedDraft&&u.pathname==='/api/billing/invoice-drafts/'+options.seedDraft.id&&method==='GET'){const p=preview(options.seedDraft.input,capPolicy);if(!p.ok)return response({error:{code:'validation'}},400);return response({...p.facts,id:options.seedDraft.id,status:revisedFacts?'superseded':'draft',version:revisedFacts?4:3,invoice_id:null,standard_cap_bps:1250,owner_override:0});}
    if(u.pathname==='/api/billing/invoice-drafts/'+draft&&method==='GET'){
      if(!facts&&options.confirmedInitially){const canned=preview({family_id:family,period_start:'2020-01-01',period_end:'2020-02-01',due_date:'2020-02-10',currency:'USD',discount:{mode:'amount',value:0},lines:[{subscription_id:first,currency:'USD',amount:4800,discount:{mode:'amount',value:0}}]},capPolicy);if(canned.ok)facts=canned.facts;} // فاتورة «اتأكدت من مكان تاني»: الخادم عنده بياناتها حتى لو الجهاز ده معملش حفظ
      return response(facts?{...facts,...(options.badDraft?{total:facts.total+1}:{}),id:draft,status:confirmed?'confirmed':'draft',version:confirmed?2:1,invoice_id:confirmed?invoice:null,standard_cap_bps:1250,owner_override:options.ownerOverride?1:0}:null);
    }
    if(u.pathname==='/api/billing/invoice-drafts/'+draft+'/confirm'&&method==='POST'){
      if(options.confirmStatus)return response({error:{code:options.confirmCode??(options.confirmStatus===400?'validation':'conflict'),message:options.confirmMessage??'FICTIONAL_PRIVATE'}},options.confirmStatus);confirmed=true;if(options.uncertainConfirm)throw new Error('FICTIONAL_PRIVATE');return response({invoice_id:invoice});
    }
    return response({error:{code:'not_found'}},404);
  });
}
// Ahmed 2:20: #/issueInvoice/<familyId> (from the billing list draft link) must open the editor directly, not the family picker.
it('opens the editor directly for an initial family id, skipping the picker',async()=>{
  localStorage.clear();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('crypto',{randomUUID:vi.fn().mockReturnValueOnce(uuid1).mockReturnValue(uuid2)});
  const host2=document.createElement('div');document.body.append(host2);const root2=createRoot(host2);
  vi.stubGlobal('fetch',fake());
  await act(async()=>root2.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')} initialFamilyId={family}/></PageTitleProvider>));
  expect(host2.textContent).not.toContain('1 · اختيار الأسرة');
  expect(host2.querySelector('.wahy-form-statusbar [aria-current="step"]')?.textContent).toBe('2 إعداد ومعاينة');
  await act(async()=>root2.unmount());host2.remove();vi.unstubAllGlobals();
});
// Gemini 121 (HIGH): «تعديل المسودة» لازم يفتح المحرر على قيم المسودة نفسها — مسودتان مختلفتان تفتحان بقيمتيهما.
it('opens a saved draft with its own period, due date, extra discount and lines — two drafts open differently',async()=>{
  localStorage.clear();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('crypto',{randomUUID:vi.fn().mockReturnValue(uuid2)});
  const input1:DraftInput={family_id:family,period_start:'2020-01-01',period_end:'2020-02-01',due_date:'2020-02-10',currency:'USD',discount:{mode:'amount',value:700},lines:[{subscription_id:first,currency:'USD',amount:4800,discount:{mode:'amount',value:0}},{subscription_id:third,currency:'USD',amount:2500,discount:{mode:'amount',value:100}}]};
  const input2:DraftInput={family_id:family,period_start:'2021-03-01',period_end:'2021-04-01',due_date:'2021-03-05',currency:'USD',discount:{mode:'bps',value:500},lines:[{subscription_id:first,currency:'USD',amount:4800,discount:{mode:'amount',value:0}}]};
  const cases:[string,DraftInput,{start:string;end:string;due:string;extra:string;checked:number}][]=[
    [draft,input1,{start:'2020-01-01',end:'2020-02-01',due:'2020-02-10',extra:'7.00',checked:2}],
    ['01ARZ3NDEKTSV4RRFFQ69G5FB1',input2,{start:'2021-03-01',end:'2021-04-01',due:'2021-03-05',extra:'5.00',checked:1}],
  ];
  for(const [draftId,seed,want] of cases){
    const h=document.createElement('div');document.body.append(h);const r=createRoot(h);
    vi.stubGlobal('fetch',fake({seedDraft:{id:draftId,input:seed}}));
    await act(async()=>r.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')} initialFamilyId={family} initialDraftId={draftId}/></PageTitleProvider>));
    expect(h.textContent).toContain('مسودة قائمة بقيمها المحفوظة'); // العنوان بقى في الشريط (م٤)؛ الشاشة بتقول الحالة في الوصف
    const field=(label:string)=>labelInput(h,label);
    expect(h.querySelector('button[data-date-field][aria-label="بداية الفترة"] .date-field-value')!.textContent).toBe(dmyv(want.start));
    expect(h.querySelector('button[data-date-field][aria-label="نهاية الفترة (مش شاملة)"] .date-field-value')!.textContent).toBe(dmyv(want.end));
    expect(h.querySelector('button[data-date-field][aria-label="تاريخ الاستحقاق"] .date-field-value')!.textContent).toBe(dmyv(want.due));
    const extra=Array.from(h.querySelectorAll('label')).find(l=>l.textContent?.startsWith('مبلغ الخصم الإضافي')||l.textContent?.startsWith('نسبة الخصم الإضافي'))?.control as HTMLInputElement;
    expect(extra.value).toBe(want.extra);
    expect(h.querySelectorAll('input[type=checkbox]:checked')).toHaveLength(want.checked);
    await act(async()=>r.unmount());h.remove();
  }
  vi.unstubAllGlobals();
});
it('refuses to open a draft that belongs to a different family',async()=>{
  localStorage.clear();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('crypto',{randomUUID:vi.fn().mockReturnValue(uuid2)});
  const other:DraftInput={family_id:'01ARZ3NDEKTSV4RRFFQ69G5FB2',period_start:'2020-01-01',period_end:'2020-02-01',due_date:'2020-02-10',currency:'USD',discount:{mode:'amount',value:0},lines:[{subscription_id:first,currency:'USD',amount:4800,discount:{mode:'amount',value:0}}]};
  const h=document.createElement('div');document.body.append(h);const r=createRoot(h);
  vi.stubGlobal('fetch',fake({seedDraft:{id:draft,input:other}}));
  await act(async()=>r.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')} initialFamilyId={family} initialDraftId={draft}/></PageTitleProvider>));
  expect(h.textContent).toContain('المسودة دي مش للأسرة دي');
  expect(h.querySelector('fieldset')).toBeNull();
  await act(async()=>r.unmount());h.remove();vi.unstubAllGlobals();
});
it('after a revision the browser hash follows the new draft id, so a reload reopens the revised draft',async()=>{
  localStorage.clear();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('crypto',{randomUUID:vi.fn().mockReturnValue(uuid2)});
  window.location.hash='#/issueInvoice/'+family+'?draft='+draft;
  const seed:DraftInput={family_id:family,period_start:'2020-01-01',period_end:'2020-02-01',due_date:'2020-02-10',invoice_date:'2020-01-01',currency:'USD',discount:{mode:'amount',value:0},lines:[{subscription_id:first,currency:'USD',amount:4800,discount:{mode:'amount',value:0}}]};
  const h=document.createElement('div');document.body.append(h);const r=createRoot(h);
  vi.stubGlobal('fetch',fake({seedDraft:{id:draft,input:seed}}));
  await act(async()=>r.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')} initialFamilyId={family} initialDraftId={draft}/></PageTitleProvider>));
  expect(h.textContent).toContain('مسودة قائمة بقيمها المحفوظة'); // العنوان بقى في الشريط (م٤)؛ الشاشة بتقول الحالة في الوصف
  const btn=(l:string)=>Array.from(h.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===l)!;
  const reasonSel=Array.from(h.querySelectorAll('select')).find(s=>s.querySelector('option')?.textContent==='اختار السبب')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')!.set!.call(reasonSel,'correction');reasonSel.dispatchEvent(new Event('change',{bubbles:true}));});
  await act(async()=>btn('معاينة الفاتورة').click());
  await act(async()=>btn('حفظ تعديل المسودة').click());
  expect(h.textContent).toContain('المسودة المحفوظة');
  expect(window.location.hash).toContain('draft='+revised);
  expect(window.location.hash).not.toContain('draft='+draft);
  // ChatGPT 22 DRAFT-AT01: اتساق الجلسة — مُعرّف الخادم = المسودة المحفوظة المعروضة = مُعامل الرابط.
  expect(h.querySelector('bdi[title="'+revised+'"]')).not.toBeNull();
  expect(h.querySelector('bdi[title="'+draft+'"]')).toBeNull();
  // الإصدار مرة واحدة: بعد التأكيد مفيش زرار إصدار تاني — الشاشة بتعرض الإيصال.
  await act(async()=>btn('تأكيد وإصدار').click());
  expect(h.querySelector('.invoice-receipt')).not.toBeNull();
  expect(Array.from(h.querySelectorAll('button')).some(b=>b.textContent==='تأكيد وإصدار')).toBe(false);
  await act(async()=>r.unmount());h.remove();
  // DRAFT-AT02: ريلود فعلي بالهاش الجديد بعد المراجعة (قبل الإصدار) بيفتح المسودة المعدّلة، من غير «المسودة ما بقتش متاحة».
  vi.stubGlobal('fetch',fake({seedDraft:{id:draft,input:seed}}));
  const h3=document.createElement('div');document.body.append(h3);const r3=createRoot(h3);
  await act(async()=>r3.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')} initialFamilyId={family} initialDraftId={draft}/></PageTitleProvider>));
  await act(async()=>{const s=Array.from(h3.querySelectorAll('select')).find(x=>x.querySelector('option')?.textContent==='اختار السبب')!;Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')!.set!.call(s,'correction');s.dispatchEvent(new Event('change',{bubbles:true}));});
  await act(async()=>Array.from(h3.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='معاينة الفاتورة')!.click());
  await act(async()=>Array.from(h3.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='حفظ تعديل المسودة')!.click());
  expect(h3.textContent).toContain('المسودة المحفوظة');
  await act(async()=>r3.unmount());h3.remove();
  window.location.hash='#/issueInvoice/'+family+'?draft='+revised;
  const h2=document.createElement('div');document.body.append(h2);const r2=createRoot(h2);
  await act(async()=>r2.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')} initialFamilyId={family} initialDraftId={revised}/></PageTitleProvider>));
  expect(h2.textContent).toContain('مسودة قائمة بقيمها المحفوظة'); // العنوان بقى في الشريط (م٤)
  expect(h2.textContent).not.toContain('المسودة ما بقتش متاحة');
  await act(async()=>r2.unmount());h2.remove();window.location.hash='';vi.unstubAllGlobals();
});
describe('sales invoice pilot',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{localStorage.clear();/* المسودات المحلية الجديدة بتتعزل بين الاختبارات */vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('crypto',{randomUUID:vi.fn().mockReturnValueOnce(uuid1).mockReturnValue(uuid2)});host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  // اختيار الأسرة بقى صف في الليست المشترك (مش زرار): الصف نفسه بيتتدّل بـaria-label «اختيار الأسرة، الاسم».
  const button=(label:string)=>(Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===label)??(label==='اختيار الأسرة'?host.querySelector<HTMLElement>('tr[aria-label^="اختيار الأسرة، "]')??undefined:undefined))as HTMLButtonElement;
  const click=async(label:string)=>{expect(button(label)).toBeTruthy();await act(async()=>button(label).click());};
  const input=(label:string)=>labelInput(host,label);
  // ٧ ديسمبر ٢٠٢٦: حقول التاريخ بقت نص dd/mm/yyyy (DateField) بدل input[type=date]، فالتيست اللي بيدي ISO بيتحوّل هنا.
  const change=async(el:HTMLInputElement,v:string)=>{expect(el).toBeTruthy();const val=/^\d{4}-\d{2}-\d{2}$/.test(v)&&el.inputMode==='numeric'?dmyv(v):v;await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,val);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});};
  // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: حقول التاريخ بقت PICKER — بنفتح التقويم ونضغط اليوم بدل ما نكتب قيمة.
  const pickDate=async(label:string,iso:string)=>{const t=host.querySelector<HTMLButtonElement>(`button[data-date-field][aria-label="${label}"]`);expect(t,label).toBeTruthy();if(!iso){const c=t!.closest('.date-field')?.querySelector<HTMLButtonElement>('.date-field-clear');if(c)await act(async()=>c.click());return;}await pickDay(host,t!,iso);};
  const shown=(label:string)=>host.querySelector<HTMLButtonElement>(`button[data-date-field][aria-label="${label}"]`)?.querySelector('.date-field-value')?.textContent??undefined;
  const choose=async(index:number)=>{const el=host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[index]!;expect(el).toBeTruthy();await act(async()=>el.click());};
  async function start(fetch= fake()){vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')}/></PageTitleProvider>));await click('اختيار الأسرة');return fetch;}
  async function prepared(fetch=fake()){await start(fetch);await choose(0);await pickDate('تاريخ الاستحقاق',currentPeriod().end);await click('معاينة الفاتورة');return fetch;}
  const posts=(fetch:ReturnType<typeof fake>)=>fetch.mock.calls.filter(c=>c[1]?.method==='POST');
  it.each(['owner','admin','marketing','sales','coordinator','teacher'] as const)('gates invoice navigation for %s',async role=>{
    const me=actor(role),fetch=fake();vi.stubGlobal('fetch',fetch);
    // بند «إصدار فاتورة» جوه منيو «العملاء» في شجرة الحسابات — بيظهر للمالك والأدمن بس
    const navLabels=visibleItems(me,SECTIONS.find(s=>s.key==='accounts')!).flatMap(i=>[i.label,...(i.children??[]).map(c=>c.label)]);expect(navLabels.includes('إصدار فاتورة')).toBe(role==='owner'||role==='admin');expect(canOpenPage(me,'issueInvoice')).toBe(role==='owner'||role==='admin');expect(fetch).not.toHaveBeenCalled();
  });
  it.each(['billing.read','billing.recordPayment'])('denies missing %s before any HTTP operation',async key=>{
    const me=actor('admin');me.permissions=me.permissions.filter(p=>p!==key);const fetch=fake();vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={me}/></PageTitleProvider>));expect(host.querySelector('.invoice-unavailable')).not.toBeNull();expect(canOpenPage(me,'issueInvoice')).toBe(false);
    await expect(policy(me,new AbortController().signal)).rejects.toMatchObject({status:403});await expect(saveDraft(me,{} as DraftInput,capPolicy,uuid1,new AbortController().signal)).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();
  });
  it.each([403,404,0])('shows unavailable and no invoice form when policy fails (%s)',async status=>{
    const fetch=fake({policyStatus:status});vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')}/></PageTitleProvider>));
    expect(host.querySelector('.invoice-unavailable')).not.toBeNull();expect(host.querySelector('fieldset')).toBeNull();expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(posts(fetch)).toHaveLength(0);expect(fetch).toHaveBeenCalledTimes(1);
  });
  // ٩ ديسمبر ٢٠٢٦ (أحمد ٣:٠٧ ص): فشل قراءة حالة الشهر كان بيسقط على `setPeriodLocked(false)` = «الشهر مفتوح»،
  // فيظن المحاسب إن القيد هيتسجل في شهر الفاتورة وهو بيروح أول فترة مفتوحة. دلوقتي الفشل معناه «مش عارفين» وبيقول كده.
  it('says the month state is unknown when the period read fails instead of claiming the month is open',async()=>{
    await start(fake({periodStatus:500}));
    expect(host.textContent).toContain('حالة الشهر مش متاحة دلوقتي');
    expect(host.textContent).toContain('حدّث الصفحة قبل الإصدار');
    expect(host.textContent).not.toContain('مقفول، فهيتسجل في أول فترة مفتوحة');
  });
  it('ChatGPT M204-M01: revision also maps the specific subscription-rejection reason to Arabic',async()=>{
    const fetch=vi.fn(async(_url:string)=>response({error:{code:'conflict',message:'subscription ended before the invoice period'}},409));
    vi.stubGlobal('fetch',fetch);
    const other:DraftInput={family_id:family,period_start:'2020-01-01',period_end:'2020-02-01',due_date:'2020-02-10',currency:'USD',discount:{mode:'amount',value:0},lines:[{subscription_id:first,currency:'USD',amount:4800,discount:{mode:'amount',value:0}}]};
    await expect(reviseDraft(actor('admin'),draft,other,capPolicy,'correction',new AbortController().signal)).rejects.toMatchObject({status:409,code:'conflict',safeConflictMessage:'اشتراك في الفاتورة انتهى أو اتوقف قبل الفترة دي. شيله من البنود أو غيّر الفترة.'});
    expect(String(fetch.mock.calls[0]![0])).toContain('/billing/invoice-drafts/'+draft+'/revise');
  });
  it('uses server cap, refuses mixed currencies, and keeps missing amount blank',async()=>{
    const fetch=await start();expect(host.textContent).toContain('12.50%');await choose(0);expect(input('قيمة البند (USD)').value).toBe('48.00');expect(host.textContent).toContain('من الاشتراك');
    await choose(1);expect(host.textContent).toContain('مينفعش تجمع اشتراكات بعملات مختلفة');expect(host.querySelectorAll('input[type=checkbox]:checked')).toHaveLength(1);
    await choose(2);const amounts=Array.from(host.querySelectorAll<HTMLInputElement>('input[aria-label^="قيمة البند (USD)"]'));expect(amounts.map(i=>i.value)).toEqual(['48.00','']);expect(amounts[1]?.placeholder).toBe('مش متاح');await choose(2);
    await pickDate('تاريخ الاستحقاق',currentPeriod().end);await change(input('مبلغ الخصم الإضافي'),'7.00');await click('معاينة الفاتورة');// 7 ديسمبر 2026: رسالة السقف بقت من المصدر المشترك وبتحمل النسبة الفعلية والسقف (مش جملة عامة).
    expect(host.textContent).toContain('أكبر من الحد المسموح');expect(posts(fetch)).toHaveLength(0);
    await change(input('مبلغ الخصم الإضافي'),'6.00');await click('معاينة الفاتورة');expect(button('حفظ كمسودة')).toBeTruthy();
  });
  it('keeps the amount field focused across ordinary edits and uses the edited amount in preview',async()=>{
    const fetch=await start();await choose(0);await pickDate('تاريخ الاستحقاق',currentPeriod().end);
    const el=host.querySelector<HTMLInputElement>('input[aria-label^="قيمة البند"]')!;expect(el).toBeTruthy();expect(el.value).toBe('48.00');await act(async()=>el.focus());expect(document.activeElement).toBe(el);
    for(const v of ['49','49.01']){await change(el,v);expect(el.value).toBe(v);expect(document.activeElement).toBe(el);expect(host.querySelector('input[aria-label^="قيمة البند"]')).toBe(el);}
    expect(host.textContent).toContain('مُدخل يدويًا');await click('معاينة الفاتورة');expect(host.querySelector('.invoice-summary')?.textContent).toContain(moneyText(4901,'USD'));expect(posts(fetch)).toHaveLength(0);
  });
  it('moves focus through family, preview, saved draft and receipt with RTL and named controls',async()=>{
    const fetch=fake();vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')}/></PageTitleProvider>));
    /* الاتجاه مش مكتوب على .invoice-screen (هو على ViewContainer جواه) وبييجي بالوراثة من <html dir="rtl">،
   فالمقاس الصح هو computed direction على الشاشة نفسها مش getAttribute. */
    const screenRoot=host.querySelector('.invoice-screen');expect(screenRoot).not.toBeNull();
    /* jsdom مابيحسبش direction: getComputedStyle بيرجّع '' (مفيش stylesheet ولا وراثة من dir)،
       فالمقاس هنا إن الشاشة فيها الحاوية اللي شايلة dir="rtl". الاتجاه المحسوب بيتقاس حي في المتصفح. */
    expect(screenRoot!.querySelector('[dir="rtl"]')).not.toBeNull();expect(host.querySelector('[aria-current=step]')?.textContent).toContain('الأسرة');expect(button('اختيار الأسرة').getAttribute('aria-label')).toContain('اختيار الأسرة، ');
    await click('اختيار الأسرة');expect(document.activeElement).toBe(host.querySelector('.wahy-form-content h3'));expect(host.querySelector('[aria-current=step]')?.textContent).toContain('إعداد');
    expect(host.querySelector('[data-view="form"] .wahy-form-main .wahy-form-statusbar-slot')).not.toBeNull();expect(host.querySelector('.wahy-form-sheet .wahy-form-grid')).not.toBeNull();expect(host.querySelector('.wahy-form-aside')).toBeNull();expect(host.querySelector('.wahy-form-layout')?.getAttribute('data-has-aside')).toBe('false');
    expect(input('بداية الفترة').labels?.[0]?.classList.contains('wahy-form-field-label')).toBe(true);expect(input('بداية الفترة').labels?.[0]?.querySelector('.wahy-form-field-required')?.textContent).toContain('*');
    expect(host.querySelector('button[data-date-field][aria-label="بداية الفترة"] .date-field-value')!.getAttribute('dir')).toBe('ltr');expect(host.querySelector('button[data-date-field][aria-label="تاريخ الاستحقاق"]')!.getAttribute('aria-required')).toBe('true');await choose(0);expect(host.querySelector('input[inputmode=decimal][aria-label^="قيمة البند"]')).not.toBeNull();
    await pickDate('تاريخ الاستحقاق',currentPeriod().end);await click('معاينة الفاتورة');expect(document.activeElement?.textContent).toBe('معاينة قبل حفظ المسودة');await click('رجوع للتعديل');expect(document.activeElement).toBe(host.querySelector('.wahy-form-content h3'));await click('معاينة الفاتورة');await click('حفظ كمسودة');expect(document.activeElement?.textContent).toContain('المسودة المحفوظة');expect(host.querySelector('[aria-current=step]')?.textContent).toContain('إصدار');expect(host.querySelector<HTMLSelectElement>('.wahy-form-content select')?.required).toBe(false);expect(button('تأكيد إلغاء المسودة').disabled).toBe(true);await click('تأكيد وإصدار');expect(document.activeElement?.textContent).toBe('تم إصدار الفاتورة');
    expect(Array.from(host.querySelectorAll<HTMLElement>('[tabindex]')).every(el=>el.tabIndex<=0)).toBe(true);expect(posts(fetch)).toHaveLength(2);
  });
  it('requires separate save and issue, shows exact persisted amounts, rejects duplicate submits and leaves a read-only receipt',async()=>{
    let release!:()=>void;const holdSave=new Promise<void>(resolve=>{release=resolve;}),fetch=fake({holdSave});await prepared(fetch);expect(posts(fetch)).toHaveLength(0);expect(button('تأكيد وإصدار')).toBeUndefined();
    await act(async()=>{button('حفظ كمسودة').click();button('حفظ كمسودة').click();});expect(posts(fetch)).toHaveLength(1);expect(button('حفظ كمسودة').disabled).toBe(true);expect(button('رجوع للتعديل').disabled).toBe(true);
    await act(async()=>release());expect(button('تأكيد وإصدار')).toBeTruthy();expect(host.textContent).toContain(moneyText(4800,'USD'));// QA 5 ديسمبر (E2/P4): صف الخصم الصفري مبيتعرضش خلاص
expect(host.textContent).not.toContain(moneyText(0,'USD'));expect(host.textContent).toContain('تاريخ الاستحقاق');expect(host.textContent).toContain('مينفعش تتعدّل');expect(host.textContent).toContain('صافي البند');expect(posts(fetch)).toHaveLength(1);
    await act(async()=>{button('تأكيد وإصدار').click();button('تأكيد وإصدار').click();});expect(posts(fetch)).toHaveLength(2);expect(host.querySelector('.invoice-receipt')).not.toBeNull();expect(host.querySelector('input')).toBeNull();expect(button('تأكيد وإصدار')).toBeUndefined();expect(host.textContent).toContain('ليس إيصال سداد');
  });
  it('retries a lost create acknowledgement with exactly the same UUID and facts, without an automatic retry',async()=>{
    const fetch=await prepared(fake({uncertainSave:true}));await click('حفظ كمسودة');expect(posts(fetch)).toHaveLength(1);expect(button('حفظ كمسودة').disabled).toBe(true);expect(button('رجوع للتعديل').disabled).toBe(true);expect(button('تأكيد وإصدار')).toBeUndefined();
    const firstBody=JSON.parse(String(posts(fetch)[0]?.[1]?.body));expect(firstBody.idempotency_key).toBe(uuid1);expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');
    await act(async()=>{button('إعادة نفس محاولة الحفظ').click();button('إعادة نفس محاولة الحفظ').click();});expect(posts(fetch)).toHaveLength(2);expect(JSON.parse(String(posts(fetch)[1]?.[1]?.body))).toEqual(firstBody);expect(crypto.randomUUID).toHaveBeenCalledTimes(1);expect(button('تأكيد وإصدار')).toBeTruthy();expect(button('إعادة نفس محاولة الحفظ')).toBeUndefined();
  });
  it('uses a fresh UUID for a separate new draft after a successful save',async()=>{
    const fetch=await prepared();await click('حفظ كمسودة');expect(JSON.parse(String(posts(fetch)[0]?.[1]?.body)).idempotency_key).toBe(uuid1);
    await click('تأكيد وإصدار'); // إنهاء الفاتورة الأولى (بيمسح المسودة المحلية والأسرة المختارة) قبل بدء مسودة جديدة منفصلة
    await act(async()=>root.render(null));await prepared(fetch);await click('حفظ كمسودة');expect(posts(fetch)).toHaveLength(3);expect(JSON.parse(String(posts(fetch)[2]?.[1]?.body)).idempotency_key).toBe(uuid2);expect(crypto.randomUUID).toHaveBeenCalledTimes(2); // 3 نداءات: حفظ + تأكيد الأولى، حفظ التانية
  });
  it('maps create 409 to replay conflict without generating a replacement key or permitting another save',async()=>{
    const fetch=await prepared(fake({writeStatus:409}));await click('حفظ كمسودة');expect(host.textContent).toContain('بيانات إعادة الحفظ أو الحساب مختلفة عن الطلب الأصلي');expect(host.textContent).not.toContain('replay differs');expect(host.textContent).not.toContain('فترة متداخلة');expect(button('حفظ كمسودة').disabled).toBe(true);expect(button('رجوع للتعديل').disabled).toBe(true);expect(button('إعادة نفس محاولة الحفظ')).toBeUndefined();await click('حفظ كمسودة');expect(posts(fetch)).toHaveLength(1);expect(crypto.randomUUID).toHaveBeenCalledTimes(1);
  });
  it('rejects a malformed UUID before any create HTTP request',async()=>{
    const fetch=fake(),p:DraftInput={family_id:family,period_start:'2026-11-01',period_end:'2026-12-01',due_date:'2026-12-01',currency:'USD',discount:{mode:'amount',value:0},lines:[{subscription_id:first,currency:'USD',amount:4800,discount:{mode:'amount',value:0}}]};vi.stubGlobal('fetch',fetch);
    await expect(saveDraft(actor('admin'),p,capPolicy,'bad',new AbortController().signal)).rejects.toMatchObject({status:400});expect(fetch).not.toHaveBeenCalled();
  });
  // منطق أودو (قرار أحمد 5 ديسمبر): المستند اللي فيه تعارض بيتفتح بقيمه المحفوظة وبيتنبّه — مش شاشة «الخدمة مش متاحة».
  it('opens a draft whose stored facts differ from the client recomputation, with a visible notice',async()=>{
    const fetch=await prepared(fake({badDraft:true}));await click('حفظ كمسودة');expect(host.querySelector('.invoice-unavailable')).toBeNull();
    expect(host.textContent).toContain('قيم المسودة المحفوظة مختلفة عن إعادة الحساب الحالية');
    expect(posts(fetch)).toHaveLength(1);
  });
  it.each([403,404])('shows unavailable for a missing or denied write route (%s)',async status=>{
    const fetch=await prepared(fake({writeStatus:status}));await click('حفظ كمسودة');expect(host.querySelector('.invoice-unavailable')).not.toBeNull();expect(button('حفظ كمسودة').disabled).toBe(true);expect(posts(fetch)).toHaveLength(1);
  });
  it('shows a safe conflict message for an overlapping period and no success receipt',async()=>{
    const fetch=await prepared(fake({confirmStatus:409,confirmMessage:'invoice period already issued'}));await click('حفظ كمسودة');await click('تأكيد وإصدار');expect(host.textContent).toContain('فترة متداخلة');expect(host.textContent).not.toContain('النظام مش بيحدد سبب التعارض');expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(host.querySelector('.invoice-receipt')).toBeNull();expect(posts(fetch)).toHaveLength(2);
  });
  // 7 ديسمبر 2026: «invoice draft conflicts with existing records» بقى له نصه العربي في CREATE_CONFLICTS،
  // فخرج من قايمة «رسالة محايدة» ودخل تست إيجابي تحته. البديل هنا رسالة مش معروفة فعلاً.
  it.each(['FICTIONAL_PRIVATE_UNKNOWN_CREATE','invoice draft replay differs FICTIONAL_PRIVATE','invoice period already issued','constructor'])('uses a neutral create conflict for non-allowlisted messages (%s)',async writeMessage=>{
    const fetch=await prepared(fake({writeStatus:409,writeMessage}));await click('حفظ كمسودة');expect(host.textContent).toContain('تعذر حفظ المسودة بسبب تعارض في السجل');expect(host.textContent).not.toContain('بيانات إعادة الحفظ أو الحساب مختلفة');expect(host.textContent).not.toContain('فترة متداخلة');expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(button('حفظ كمسودة').disabled).toBe(true);expect(posts(fetch)).toHaveLength(1);
  });
  it.each(['invoice draft conflicts with existing records','invoice confirmation conflicts with existing records','invoice period already issued FICTIONAL_PRIVATE','invoice draft replay differs','FICTIONAL_PRIVATE'])('does not infer a locked period or overlap from ambiguous confirm conflict (%s)',async confirmMessage=>{
    const fetch=await prepared(fake({confirmStatus:409,confirmMessage}));await click('حفظ كمسودة');await click('تأكيد وإصدار');expect(host.textContent).toContain('تعارض في السجل من غير ما يوضح التفاصيل');expect(host.textContent).toContain('حدّث الصفحة وراجع المسودة والفترة');expect(host.textContent).not.toContain('فترة متداخلة');expect(host.textContent).not.toContain('بيانات إعادة الحفظ أو الحساب مختلفة');expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(host.querySelector('.invoice-receipt')).toBeNull();expect(posts(fetch)).toHaveLength(2);
  });
  it('renders the exact neutral Arabic confirmation conflict for an unknown server detail without leaking it',async()=>{
    const raw='FICTIONAL_PRIVATE_UNKNOWN_409',fetch=await prepared(fake({confirmStatus:409,confirmMessage:raw}));await click('حفظ كمسودة');await click('تأكيد وإصدار');expect(host.querySelector('.invoice-state[role=alert]')?.textContent).toBe('العملية ما تمتش، والمسودة زي ما هي من غير أي تغيير. النظام رجّع تعارض في السجل من غير ما يوضح التفاصيل. حدّث الصفحة وراجع المسودة والفترة وجرّب تاني؛ ولو التعارض فضل، المالك يراجع دفتر الحسابات.');expect(host.textContent).not.toContain(raw);expect(host.querySelector('.invoice-receipt')).toBeNull();expect(posts(fetch)).toHaveLength(2);
  });

  it('invoice draft conflicts with existing records: نصه العربي الخاص مش الرسالة المحايدة (7 ديسمبر)',async()=>{
    const fetch=await prepared(fake({writeStatus:409,writeMessage:'invoice draft conflicts with existing records'}));await click('حفظ كمسودة');
    expect(host.textContent).toContain('المسودة اتصادمت مع سجل تاني في نفس اللحظة');
    expect(host.textContent).not.toContain('تعذر حفظ المسودة بسبب تعارض في السجل');
  });
  it('requires actual conflict code and status for the allowlisted overlap message',async()=>{
    const fetch=await prepared(fake({confirmStatus:409,confirmCode:'validation',confirmMessage:'invoice period already issued'}));await click('حفظ كمسودة');await click('تأكيد وإصدار');expect(host.textContent).toContain('تعارض في السجل من غير ما يوضح التفاصيل');expect(host.textContent).not.toContain('فترة متداخلة');
  });
  it('family picker draws no search box or pager of its own: they belong to the shared control panel (Ahmed 9 Dec)',async()=>{
    await act(async()=>{vi.stubGlobal('fetch',fake());root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')}/></PageTitleProvider>);});
    await act(async()=>{await new Promise(r=>setTimeout(r,60));});
    expect(host.querySelector('tr[aria-label^="اختيار الأسرة، "]')).not.toBeNull();
    expect(host.querySelector('input[type=search],input[placeholder="اكتب اسم الأسرة"]')).toBeNull();
    expect(Array.from(host.querySelectorAll('button')).some(b=>['السابقة','التالية'].includes(b.textContent??''))).toBe(false);
    expect(host.querySelector('.wahy-form-view[data-record]')).not.toBeNull();
  });
  it('shows a distinct policy conflict instead of unavailable or empty data',async()=>{
    const fetch=fake({policyStatus:409});vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')}/></PageTitleProvider>));/* كان بيدوّر على نص مكتوب بإيد («تعارض في السجل») مش موجود في سجل الرسائل؛
       سجل الرسائل بيقول لـconflict: «البيانات اتغيّرت…». فالتست بقى يتحقق من نص السجل نفسه. */
    expect(host.textContent).toContain(ERROR_CODE_TEXT.conflict);expect(host.querySelector('.invoice-unavailable')).toBeNull();expect(button('اختيار الأسرة')).toBeUndefined();expect(posts(fetch)).toHaveLength(0);
  });
  it('a preview press blocked by an uncertain save shows a visible reason',async()=>{
    await prepared(fake({uncertainSave:true}));await click('حفظ كمسودة');
    const back=button('رجوع للتعديل');if(back)await click('رجوع للتعديل');
    const prep=button('معاينة الفاتورة');if(prep)await click('معاينة الفاتورة');
    expect(host.querySelector('[role=alert]')?.textContent).toBeTruthy();
  });
  it('editing a saved draft locks the period inputs and a blocked preview says why',async()=>{
    await prepared(fake());await click('حفظ كمسودة');await click('تعديل المسودة');
    const start=input('بداية الفترة'),end=input('نهاية الفترة (مش شاملة)');
    expect(start.disabled).toBe(true);expect(end.disabled).toBe(true);
    await click('معاينة الفاتورة');
    expect(host.querySelector('[role=alert]')?.textContent).toContain('سبب');
  });
  it('blocks writes after uncertain confirmation and recovers only by reading saved status',async()=>{
    const fetch=await prepared(fake({uncertainConfirm:true}));await click('حفظ كمسودة');await click('تأكيد وإصدار');expect(host.textContent).toContain('نتيجة العملية مش مؤكدة');expect(button('تأكيد وإصدار').disabled).toBe(true);await click('مراجعة حالة المسودة من النظام');expect(host.querySelector('.invoice-receipt')).not.toBeNull();expect(posts(fetch)).toHaveLength(2);
  });
  it('blocks sales even with the record-payment grant and a forged read grant, including direct writes',async()=>{
    const me=actor('sales'),fetch=fake();expect(me.permissions).toContain('billing.recordPayment');me.permissions.push('billing.read');vi.stubGlobal('fetch',fetch);
    const navLabels=visibleItems(me,SECTIONS.find(s=>s.key==='accounts')!).flatMap(i=>[i.label,...(i.children??[]).map(c=>c.label)]);expect(navLabels).not.toContain('إصدار فاتورة');
    await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={me}/></PageTitleProvider>));expect(host.querySelector('.invoice-unavailable')).not.toBeNull();expect(button('حفظ كمسودة')).toBeUndefined();expect(button('تأكيد وإصدار')).toBeUndefined();
    const signal=new AbortController().signal;await expect(saveDraft(me,{} as DraftInput,capPolicy,uuid1,signal)).rejects.toMatchObject({status:403});await expect(confirmDraft(me,{} as DraftView,signal)).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();
  });
  it('requires due date and rejects equal or reversed period before preview',async()=>{
    const fetch=await start();await choose(0);expect(host.querySelector('button[data-date-field][aria-label="تاريخ الاستحقاق"]')!.getAttribute('aria-required')).toBe('true');expect(shown('تاريخ الاستحقاق')).toBe(dmyv(defaultDueDate()));await pickDate('تاريخ الاستحقاق','');await click('معاينة الفاتورة');expect(host.textContent).toContain('تاريخ الاستحقاق إجباري');expect(button('حفظ كمسودة')).toBeUndefined();
    await pickDate('تاريخ الاستحقاق',currentPeriod().end);await pickDate('نهاية الفترة (مش شاملة)',currentPeriod().start);await click('معاينة الفاتورة');expect(host.textContent).toContain('نهاية الفترة لازم تكون بعد البداية');expect(button('حفظ كمسودة')).toBeUndefined();await pickDate('نهاية الفترة (مش شاملة)','2019-01-01');await click('معاينة الفاتورة');expect(host.textContent).toContain('نهاية الفترة لازم تكون بعد البداية');expect(posts(fetch)).toHaveLength(0);
  });
  it('defaults the due date to the invoice date plus the payment terms from settings',async()=>{
    await start(fake({policy:{...capPolicy,payment_terms_days:30}}));await choose(0);
    expect(shown('تاريخ الاستحقاق')).toBe(dmyv(defaultDueDate(30)));
  });
  it('opens a legacy draft that has no invoice date on the server without a mismatch block, and fills today when revised',async()=>{
    const legacy={id:draft,input:{family_id:family,period_start:currentPeriod().start,period_end:currentPeriod().end,due_date:currentPeriod().end,currency:'USD' as const,discount:{mode:'amount' as const,value:0},lines:[{subscription_id:first,currency:'USD' as const,amount:4800,discount:{mode:'amount' as const,value:0}}]}};
    const fetch=fake({seedDraft:legacy});vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')} initialFamilyId={family} initialDraftId={draft}/></PageTitleProvider>));
    await act(async()=>{await new Promise(r=>setTimeout(r,30));});
    expect(host.textContent).not.toContain('مختلفة عن إعادة الحساب');
    if(button('تعديل المسودة'))await click('تعديل المسودة');
    expect(shown('تاريخ الفاتورة')).toBe(dmyv(todayDate()));
  });
  it('warns that a draft invoice date came from the period end (old backfilled draft) until the user sets the real issue date',async()=>{
    const start='2026-10-01',end='2026-11-01';
    const legacy={id:draft,input:{family_id:family,period_start:start,period_end:end,due_date:end,invoice_date:end,currency:'USD' as const,discount:{mode:'amount' as const,value:0},lines:[{subscription_id:first,currency:'USD' as const,amount:4800,discount:{mode:'amount' as const,value:0}}]}};
    const fetch=fake({seedDraft:legacy});vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')} initialFamilyId={family} initialDraftId={draft}/></PageTitleProvider>));
    await act(async()=>{await new Promise(r=>setTimeout(r,30));});
    if(button('تعديل المسودة'))await click('تعديل المسودة');
    expect(host.textContent).toContain('تاريخ الفاتورة ده تاريخ نهاية الفترة (مسودة قديمة)');
    await pickDate('تاريخ الفاتورة',todayDate());
    expect(host.textContent).not.toContain('تاريخ نهاية الفترة (مسودة قديمة)');
  });
  it('shows no terms text and says so when the academy has none',async()=>{
    await start(fake({terms:''}));await choose(0);
    await act(async()=>{await new Promise(r=>setTimeout(r,60));});
    expect(host.textContent).toContain('مفيش شروط مكتوبة في إعدادات الأكاديمية');
  });
  it('says the terms are unreadable when academy settings fail, instead of implying there are none',async()=>{
    await start(fake({settingsStatus:404}));await choose(0);
    await act(async()=>{await new Promise(r=>setTimeout(r,60));});
    expect(host.textContent).toContain('الشروط مش متاحة للقراءة دلوقتي');
    expect(host.textContent).not.toContain('مفيش شروط مكتوبة');
  });
  it('keeps the locked-period banner in step with the invoice date month',async()=>{
    await start(fake({lockedMonths:['2026-10']}));await choose(0);
    await act(async()=>{await new Promise(r=>setTimeout(r,60));});
    await pickDate('تاريخ الفاتورة','2026-10-15');
    await act(async()=>{await new Promise(r=>setTimeout(r,60));});
    expect(host.textContent).toContain('مقفول في الحسابات');
    await pickDate('تاريخ الفاتورة','2026-09-15');
    await act(async()=>{await new Promise(r=>setTimeout(r,60));});
    expect(shown('تاريخ الفاتورة')).toBe('15/09/2026'); // الحقل بقى بيمنع تواريخ بعد النهاردة (max)، فبنروح لشهر مفتوح فات
    expect(host.textContent).not.toContain('مقفول في الحسابات');
  });
  it('rejects an empty invoice date before preview and shows the date in the preview when it is valid',async()=>{
    await start(fake());await choose(0);
    await pickDate('تاريخ الفاتورة','');await pickDate('تاريخ الاستحقاق',currentPeriod().end);await click('معاينة الفاتورة');
    expect(host.textContent).toContain('تاريخ الفاتورة مش صحيح. اكتب تاريخ حقيقي يوم/شهر/سنة.');
    await pickDate('تاريخ الفاتورة','2026-11-30');await click('معاينة الفاتورة');
    expect(host.textContent).toContain('معاينة قبل حفظ المسودة');
    const terms=Array.from(host.querySelectorAll('dt')).find(d=>d.textContent==='تاريخ الفاتورة');
    expect(terms?.nextElementSibling?.textContent).toBeTruthy();
  });
  it('restores an edited invoice date from the device draft after a reload',async()=>{
    const fetch=fake();await start(fetch);await choose(0);
    await pickDate('تاريخ الفاتورة','2026-11-11');
    await act(async()=>root.unmount());
    root=createRoot(host);
    await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')}/></PageTitleProvider>));
    await act(async()=>{await new Promise(r=>setTimeout(r,60));});
    if(button('اختيار الأسرة')){await click('اختيار الأسرة');await choose(0);await act(async()=>{await new Promise(r=>setTimeout(r,60));});}
    expect(shown('تاريخ الفاتورة')).toBe(dmyv('2026-11-11'));
  });
  it('shows the academy terms that will print under the invoice',async()=>{
    await start(fake({terms:'الشروط: الدفع خلال 7 أيام من تاريخ الفاتورة.'}));await choose(0);
    await act(async()=>{await new Promise(r=>setTimeout(r,60));});
    expect(host.textContent).toContain('الشروط والأحكام');
    expect(host.textContent).toContain('الدفع خلال 7 أيام من تاريخ الفاتورة.');
  });
  it('warns that the invoice month is closed in the accounts instead of staying silent',async()=>{
    await start(fake({locked:true}));await choose(0);
    await act(async()=>{await new Promise(r=>setTimeout(r,60));});
    expect(host.textContent).toContain('مقفول في الحسابات');
    expect(host.textContent).toContain('تاريخ الفاتورة نفسه ما بيتغيّرش');
  });
  it('shows no locked-period banner when the month is open',async()=>{
    await start(fake({locked:false}));await choose(0);
    await act(async()=>{await new Promise(r=>setTimeout(r,60));});
    expect(host.textContent).not.toContain('مقفول في الحسابات');
  });
  it('defaults the invoice date to today and saves an edited invoice date with the draft',async()=>{
    const fetch=await start();await choose(0);
    expect(shown('تاريخ الفاتورة')).toBe(dmyv(todayDate()));
    await pickDate('تاريخ الفاتورة','2026-11-30');await pickDate('تاريخ الاستحقاق',currentPeriod().end);await click('معاينة الفاتورة');
    expect(host.textContent).toContain('تاريخ الفاتورة');
    await click('حفظ كمسودة');
    const body=posts(fetch).map(c=>JSON.parse(String(c[1]?.body)) as {idempotency_key?:string;invoice_date?:string}).find(b=>b.idempotency_key);expect(body?.invoice_date).toBe('2026-11-30');
  });
  it('a due date before the invoice date is ALLOWED with a warning (قرار 5 ديسمبر أ — زي أودو)',async()=>{
    // قرار المالك 5 ديسمبر (أ): تاريخ الإصدار = يوم الإصدار الفعلي، والاستحقاق قبله مسموح وطبيعي.
    // الواجهة بتحذّر ومش بتمنع، وتاريخ المستند ما بيتغيّرش عشان الاستحقاق.
    const fetch=await start();await choose(0);await pickDate('تاريخ الاستحقاق','2019-01-01');
    expect(host.textContent).toContain('تاريخ الاستحقاق قبل تاريخ الإصدار');
    expect(shown('تاريخ الفاتورة')).toBe(dmyv(todayDate())); // تاريخ المستند ما اتحركش
    await click('معاينة الفاتورة');
    await click('حفظ كمسودة');
    expect(posts(fetch).length).toBeGreaterThan(0); // الاستحقاق القديم مش بيمنع الحفظ
  });
  it('rejects impossible ISO dates at the adapter validation boundary',()=>{
    const p:DraftInput={family_id:family,period_start:'2026-11-01',period_end:'2026-12-01',due_date:'2026-02-30',currency:'USD',discount:{mode:'amount',value:0},lines:[{subscription_id:first,currency:'USD',amount:4800,discount:{mode:'amount',value:0}}]};
    for(const date of ['', '2026-02-30','2026-2-01','2026-13-01'])expect(preview({...p,due_date:date},capPolicy)).toMatchObject({ok:false,message:'تاريخ الاستحقاق إجباري ولازم يكون تاريخ صحيح.'});
    expect(preview({...p,due_date:'2026-12-01',period_end:p.period_start},capPolicy).ok).toBe(false);
  });
  it('blocks an owner-override draft for admin without a confirm POST',async()=>{
    const fetch=await prepared(fake({ownerOverride:true}));await click('حفظ كمسودة');expect(host.textContent).toContain('الإدارة مش بتقدر تأكدها');expect(button('تأكيد وإصدار').disabled).toBe(true);await click('تأكيد وإصدار');expect(posts(fetch)).toHaveLength(1);
  });
  // Gemini 127/128/129: نصوص الخصم والبند الموحدة — نوع/مبلغ، قيمة البند بدل السعر المتفق عليه، ونص الحد المختصر.
it('discount and line wording: «نوع/مبلغ …», unified «قيمة البند», short cap note',async()=>{
  await start(fake());
  expect(host.textContent).toContain('أقصى خصم');
  // ٧ ديسمبر ٢٠٢٦: الجملة القديمة «(العادي …، والمالك ليه حد تاني)» كانت بتتقري كأنها مكسورة، فاتفصلت لجملتين واضحتين.
  // ٧ ديسمبر ٢٠٢٦: النص بقى حسب دور اللي قاعد — الحساب الإداري سقفه هو الحد العادي، فمفيش تكرار للرقم.
  expect(host.textContent).toContain('ده حدك في إعدادات الأكاديمية');
  expect(host.textContent).not.toContain('حد الخصم:');
  expect(host.textContent).toContain('قيمة البند:');
  expect(host.textContent).not.toContain('السعر المتفق عليه');
  await choose(0);
  const labels=Array.from(host.querySelectorAll('label')).map(l=>l.textContent);
  expect(labels.some(l=>l?.startsWith('نوع خصم البند'))).toBe(true);
  expect(labels).toContain('مبلغ خصم البند');
  expect(labels.some(l=>l?.startsWith('نوع الخصم الإضافي'))).toBe(true);
  expect(labels).toContain('مبلغ الخصم الإضافي');
});
it('rechecks current actor cap before confirming and blocks a newly excessive discount',async()=>{
    const fetch=await start(fake({confirmCap:500}));await choose(0);await pickDate('تاريخ الاستحقاق',currentPeriod().end);await change(input('مبلغ الخصم الإضافي'),'6.00');await click('معاينة الفاتورة');await click('حفظ كمسودة');await click('تأكيد وإصدار');expect(host.textContent).toContain('أكبر من الحد المسموح');expect(posts(fetch)).toHaveLength(1);expect(host.querySelector('.invoice-receipt')).toBeNull();
  });
  it('maps a server confirmation 400 to safe discount validation, not an overlap conflict',async()=>{
    const fetch=await prepared(fake({confirmStatus:400}));await click('حفظ كمسودة');await click('تأكيد وإصدار');expect(host.textContent).toContain('حد الخصم المسموح للحساب الحالي');expect(host.textContent).not.toContain('فترة متداخلة');expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(host.querySelector('.invoice-receipt')).toBeNull();expect(posts(fetch)).toHaveLength(2);
  });
  it('pins half-up integer allocation in subscription ID order and owner/admin cap boundaries',()=>{
    const owner:Policy={actor_role:'owner',cap_bps:10000,standard_cap_bps:1250},p:DraftInput={family_id:family,period_start:'2026-11-01',period_end:'2026-12-01',due_date:'2026-12-01',currency:'USD',discount:{mode:'amount',value:60},lines:[{subscription_id:third,currency:'USD',amount:203,discount:{mode:'amount',value:0}},{subscription_id:first,currency:'USD',amount:101,discount:{mode:'bps',value:5000}}]};
    const result=preview(p,owner);expect(result.ok).toBe(true);if(!result.ok)throw Error('Expected valid preview');
    expect(result.facts.lines.map(l=>[l.subscription_id,l.line_discount,l.invoice_discount])).toEqual([[first,51,50],[third,0,10]]);expect([result.facts.subtotal,result.facts.discount_total,result.facts.total]).toEqual([304,111,193]);
    const view:DraftView={...result.facts,id:draft,status:'draft',version:1,invoice_id:null,standard_cap_bps:1250,owner_override:1};
    expect(confirmationProblem(view,owner)).toBeNull();expect(confirmationProblem(view,capPolicy)).toContain('أكبر من الحد المسموح');expect(confirmationProblem(view,{...capPolicy,cap_bps:9000,standard_cap_bps:9000})).toContain('الإدارة مش بتقدر تأكدها');
    expect(decimalMinor('0.01')).toBe(1);expect(decimalMinor('-0')).toBeNull();expect(decimalMinor('1.001')).toBeNull();expect(preview({...p,lines:[{...p.lines[0]!,amount:1.5}]},owner).ok).toBe(false);
  });
  it('keeps Cairo month, exact minor units, aggregate cap and currency rules explicit',()=>{
    expect(currentPeriod(new Date('2026-11-30T22:30:00Z'))).toEqual({start:'2026-12-01',end:'2027-01-01'});
    const p:DraftInput={family_id:family,period_start:'2026-11-01',period_end:'2026-12-01',due_date:'2026-12-01',currency:'USD',discount:{mode:'amount',value:0},lines:[{subscription_id:first,currency:'USD',amount:4800,discount:{mode:'amount',value:600}}]};
    expect(preview(p,capPolicy).ok).toBe(true);expect(preview({...p,discount:{mode:'amount',value:1}},capPolicy).ok).toBe(false);
    expect(preview({...p,lines:[{...p.lines[0]!,currency:'EGP'}]},capPolicy).ok).toBe(false);expect(preview({...p,discount:{mode:'amount',value:-0}},capPolicy).ok).toBe(false);
  });
  it('prefills the sibling discount from settings and keeps a manual edit',async()=>{
    const pol:Policy={...capPolicy,sibling:{mode:'percent',bps:1000,fixed:{USD:0,EGP:0},scope:'all'}};
    await start(fake({policy:pol}));expect(host.querySelector('[data-sibling-note]')).not.toBeNull();await choose(0);
    const values=()=>Array.from(host.querySelectorAll<HTMLInputElement>('input')).map(i=>i.value);
    expect(values()).toContain('4.80');
    const disc=Array.from(host.querySelectorAll<HTMLInputElement>('input')).find(i=>i.value==='4.80')!;await change(disc,'1');
    const amount=Array.from(host.querySelectorAll<HTMLInputElement>('input')).find(i=>i.value==='48.00')!;await change(amount,'50');
    expect(values()).toContain('1');expect(values()).not.toContain('5.00');
  });
  it('shows no sibling note when the policy has it off',async()=>{await start(fake());expect(host.querySelector('[data-sibling-note]')).toBeNull();});
});

describe('invoice local drafts (UX ask 2: refresh never loses half-written work)',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('crypto',{randomUUID:vi.fn().mockReturnValueOnce(uuid1).mockReturnValue(uuid2)});localStorage.clear();host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  const me=actor('admin');
  const draftKey='wahy.draft.issueInvoice.'+me.user.id+'.'+family,pickKey='wahy.draft.issueInvoicePick.'+me.user.id;
  // اختيار الأسرة بقى صف في الليست المشترك (مش زرار): الصف نفسه بيتتدّل بـaria-label «اختيار الأسرة، الاسم».
  const button=(label:string)=>(Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===label)??(label==='اختيار الأسرة'?host.querySelector<HTMLElement>('tr[aria-label^="اختيار الأسرة، "]')??undefined:undefined))as HTMLButtonElement;
  const click=async(label:string)=>{expect(button(label)).toBeTruthy();await act(async()=>button(label).click());};
  const input=(label:string)=>labelInput(host,label);
  // ٧ ديسمبر ٢٠٢٦: حقول التاريخ بقت نص dd/mm/yyyy (DateField) بدل input[type=date]، فالتيست اللي بيدي ISO بيتحوّل هنا.
  const change=async(el:HTMLInputElement,v:string)=>{expect(el).toBeTruthy();const val=/^\d{4}-\d{2}-\d{2}$/.test(v)&&el.inputMode==='numeric'?dmyv(v):v;await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,val);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});};
  // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: التاريخ بقى PICKER — بنفتح التقويم ونضغط اليوم.
  const pickDate=async(label:string,iso:string)=>{const t=host.querySelector<HTMLButtonElement>(`button[data-date-field][aria-label="${label}"]`);expect(t,label).toBeTruthy();await pickDay(host,t!,iso);};
  const shown=(label:string)=>host.querySelector<HTMLButtonElement>(`button[data-date-field][aria-label="${label}"]`)?.querySelector('.date-field-value')?.textContent??undefined;
  const choose=async(index:number)=>{const el=host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[index]!;expect(el).toBeTruthy();await act(async()=>el.click());};
  const start=async(f=fake())=>{vi.stubGlobal('fetch',f);await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={me}/></PageTitleProvider>));return f;};
  const refresh=async()=>{ // ريفريش حقيقي: فك وإعادة تركيب كاملة على حاوية جديدة
    await act(async()=>root.unmount());host.remove();host=document.createElement('div');document.body.append(host);root=createRoot(host);
    await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={me}/></PageTitleProvider>));
  };
  it('edits to a saved server draft survive a refresh and come back with the restore notice (QA ك8)',async()=>{
    const seedInput:DraftInput={family_id:family,period_start:'2020-01-01',period_end:'2020-02-01',due_date:'2020-02-10',currency:'USD',discount:{mode:'amount',value:0},lines:[{subscription_id:first,currency:'USD',amount:5000,discount:{mode:'amount',value:0}}]};
    const open=async()=>{vi.stubGlobal('fetch',fake({seedDraft:{id:draft,input:seedInput}}));await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={me} initialFamilyId={family} initialDraftId={draft}/></PageTitleProvider>));};
    await open();
    const amount=()=>host.querySelector<HTMLInputElement>('input[aria-label^="قيمة البند"]')!;
    expect(amount().value).toBe('50.00');
    await change(amount(),'55.00');
    expect(amount().value).toBe('55.00');
    await act(async()=>root.unmount());host.remove();host=document.createElement('div');document.body.append(host);root=createRoot(host);
    await open();
    expect(amount().value).toBe('55.00');
    expect(host.textContent).toContain('اتفتحت مسودة محفوظة على الجهاز ده');
  });
  it('unsaved edits survive a refresh after re-picking the family, and the last family is NOT auto-restored (قرار 5 ديسمبر)',async()=>{
    await start();await click('اختيار الأسرة');await choose(0);await pickDate('تاريخ الاستحقاق',currentPeriod().end);
    expect(localStorage.getItem(pickKey)).toBeNull(); // مفيش «آخر أسرة» بتتحفظ أصلًا
    await refresh();
    // القرار: الشاشة بتبدأ باختيار الأسرة، مش بفورم آخر أسرة
    expect(input('تاريخ الاستحقاق')).toBeUndefined();
    expect(host.querySelectorAll('input[type=checkbox]:checked')).toHaveLength(0);
    await click('اختيار الأسرة');await choose(0);
    await act(async()=>{await new Promise(r=>setTimeout(r,30));});
    expect(host.textContent).toContain('أسرة تجريبية'); // رجعت لما اختارناها بنفسنا
    expect(shown('تاريخ الاستحقاق')).toBe(dmyv(currentPeriod().end)); // والحقول المحفوظة رجعت من المسودة
  });
  it('a successful issue clears the local draft (D4)',async()=>{
    await start();await click('اختيار الأسرة');await choose(0);await pickDate('تاريخ الاستحقاق',currentPeriod().end);await click('معاينة الفاتورة');await click('حفظ كمسودة');await click('تأكيد وإصدار');
    expect(host.textContent).toContain('تم إصدار الفاتورة');
    expect(localStorage.getItem(draftKey)).toBeNull();
  });
  it('leaving back to the family picker clears the unsaved draft (cancel rule)',async()=>{
    await start();await click('اختيار الأسرة');await choose(0);
    expect(localStorage.getItem(draftKey)).not.toBeNull();
    await click('اختيار أسرة أخرى');
    expect(localStorage.getItem(draftKey)).toBeNull();
    expect(localStorage.getItem(pickKey)).toBeNull();
    await refresh();
    expect(host.textContent).toContain('اختيار الأسرة'); // مفيش استرجاع بعد المسح
  });
  it('a money draft older than 24 hours is dropped (A3: prices move; the stricter TTL until the owner decides)',async()=>{
    localStorage.setItem(draftKey,JSON.stringify({v:1,at:new Date(Date.now()-25*3600000).toISOString(),period:{start:'2020-01-01',end:'2020-02-01'},due:'2020-02-10',edits:{},mode:'amount',discount:'0',saved:null,editing:true}));
    await start();await click('اختيار الأسرة');
    expect(shown('تاريخ الاستحقاق')).not.toBe(dmyv('2020-02-10')); // القيمة القديمة مترجعتش
  });
  it('a draft with a FUTURE timestamp is dropped (A5: a mis-set device clock must not pin a draft forever)',async()=>{
    localStorage.setItem(draftKey,JSON.stringify({v:1,at:new Date(Date.now()+3600000).toISOString(),period:{start:'2020-01-01',end:'2020-02-01'},due:'2020-02-10',edits:{},mode:'amount',discount:'0',saved:null,editing:true}));
    await start();await click('اختيار الأسرة');
    expect(shown('تاريخ الاستحقاق')).not.toBe(dmyv('2020-02-10'));
    expect(localStorage.getItem(draftKey)).toBeNull();
  });
  it('a restored line whose live subscription price moved shows a drift warning (A3)',async()=>{
    localStorage.clear(); // من غير اختيار أسرة محفوظ من تست سابق — الويزارد يبدأ باختيار الأسرة
    localStorage.setItem(draftKey,JSON.stringify({v:1,at:new Date().toISOString(),period:currentPeriod(),due:currentPeriod().end,invoiceDate:todayDate(),edits:{[first]:{amount:'40.00',source:'subscription',discountMode:'amount',discountValue:'0',auto:true}},mode:'amount',discount:'0',saved:null,editing:true})); // السعر الحي 48.00
    await start();await click('اختيار الأسرة');
    expect(host.textContent).toContain('اتغير من وقت ما اتخزنت المسودة');
  });
  it('a restored line whose price is UNCHANGED shows no drift warning (A3 control)',async()=>{
    localStorage.setItem(draftKey,JSON.stringify({v:1,at:new Date().toISOString(),period:{start:'2020-01-01',end:'2020-02-01'},due:'2020-02-10',edits:{[first]:{amount:'48.00',source:'subscription',discountMode:'amount',discountValue:'0',auto:true}},mode:'amount',discount:'0',saved:null,editing:true}));
    await start();await click('اختيار الأسرة');
    expect(host.textContent).not.toContain('اتغير من وقت ما اتخزنت المسودة');
  });
  it('a truncated (unparseable JSON) draft loads safely as no draft (A6: the raw JSON.parse failure path)',async()=>{
    localStorage.setItem(draftKey,'{"v":1,"at":"2026-12-02T08:00:00.000Z","per'); // JSON مكسور أصلًا
    await start();await click('اختيار الأسرة');
    expect(shown('تاريخ الاستحقاق')).toBe(dmyv(defaultDueDate())); // مفيش استرجاع: الافتراضي بس
    expect(host.textContent).not.toContain('مسودة محفوظة على الجهاز');
  });
  it('a corrupted/schema-changed draft loads safely as no draft (D13/M9)',async()=>{
    localStorage.setItem(draftKey,JSON.stringify({v:99,at:new Date().toISOString()})); // إصدار أقدم/أحدث
    localStorage.setItem(pickKey,'not json at all');
    await start();
    expect(host.textContent).toContain('اختيار الأسرة'); // فورم سليم من غير شاشة بيضا
  });
  it('a shape-corrupted v1 draft (fields missing or wrong type) is dropped, field by field (M9)',async()=>{
    const base={v:1,at:new Date().toISOString(),period:{start:'2020-01-01',end:'2020-02-01'},due:'2020-02-10',edits:{},mode:'amount' as const,discount:'0',saved:null,editing:true};
    for(const mut of [{period:null},{edits:[]},{discount:5},{saved:{}},{mode:'weird'},{due:42}]){
      localStorage.setItem(draftKey,JSON.stringify({...base,...mut}));
      await start();await click('اختيار الأسرة');
      expect(shown('تاريخ الاستحقاق')).not.toBe(dmyv('2020-02-10')); // المسودة المكسورة مترجعتش
      await act(async()=>root.unmount());host.remove();host=document.createElement('div');document.body.append(host);root=createRoot(host);
      localStorage.removeItem(draftKey);localStorage.removeItem(pickKey); // تنضيف بين الجولات: الأسرة المختارة كمان بتتخزن
    }
  });
  it('opening the form writes NO draft; the first real edit does (M1: a stale default period can never come back)',async()=>{
    await start();await click('اختيار الأسرة');
    expect(localStorage.getItem(draftKey)).toBeNull(); // مجرد الفتح مبيكتبش مسودة بالقيم الافتراضية
    await choose(0); // أول تعديل حقيقي
    expect(localStorage.getItem(draftKey)).not.toBeNull();
  });
  it('a restored draft shows a dated banner whose discard clears it (M1)',async()=>{
    await start();await click('اختيار الأسرة');await choose(0);
    await refresh();
    await click('اختيار الأسرة');await choose(0); // مفيش استرجاع تلقائي لآخر أسرة — بنختارها بنفسنا
    await act(async()=>{await new Promise(r=>setTimeout(r,30));});
    expect(host.textContent).toContain('مسودة محفوظة على الجهاز'); // البانر واضح ومؤرخ
    await click('تجاهلها وابدأ من جديد');
    expect(localStorage.getItem(draftKey)).toBeNull();
    expect(host.querySelectorAll('input[type=checkbox]:checked')).toHaveLength(0);
    expect(host.textContent).not.toContain('مسودة محفوظة على الجهاز');
  });
  it('a restored draft whose server draft is gone resets to a clean form with a notice (M2)',async()=>{
    localStorage.setItem(draftKey,JSON.stringify({v:1,at:new Date().toISOString(),period:{start:'2020-01-01',end:'2020-02-01'},due:'2020-02-10',edits:{},mode:'amount',discount:'0',saved:{id:'01ARZ3NDEKTSV4RRFFQ69G5FZZ',facts:{}},editing:false})); // مُعرّف بصيغة صحيحة بس مش موجود على الخادم (404)
    await start();await click('اختيار الأسرة');
    await act(async()=>{await new Promise(r=>setTimeout(r,30));}); // قراءة المسودة الميتة بترجع 404
    expect(host.textContent).toContain('مبقاش فيها مسودة قابلة للتعديل'); // QA 5 ديسمبر (P2): كلام بيقول إيه حصل وأعمل إيه، من غير «اتلغت من مكان تاني»
    expect(localStorage.getItem(draftKey)).toBeNull();
    expect(button('معاينة الفاتورة')).toBeTruthy(); // فورم نضيف مش شاشة عالقة
  });
  it('a restored draft whose read is FORBIDDEN is kept and shows the read error, never wiped (A1d: a permission change must not delete work)',async()=>{
    localStorage.setItem(draftKey,JSON.stringify({v:1,at:new Date().toISOString(),period:{start:'2020-01-01',end:'2020-02-01'},due:'2020-02-10',edits:{},mode:'amount',discount:'0',saved:{id:'01ARZ3NDEKTSV4RRFFQ69G5FZZ',facts:{}},editing:false}));
    await start(fake({forbiddenDraftId:'01ARZ3NDEKTSV4RRFFQ69G5FZZ'}));await click('اختيار الأسرة');
    await act(async()=>{await new Promise(r=>setTimeout(r,30));});
    expect(localStorage.getItem(draftKey)).not.toBeNull(); // المسودة بتفضل
    expect(host.textContent).not.toContain('ما بقتش متاحة'); // مفيش مسح ولا فورم فاضي
    expect(host.querySelector('[role=alert]')).not.toBeNull(); // خطأ القراءة ظاهر
  });
  it('a draft confirmed elsewhere ends on an already-issued screen, never a blank form (A1a: duplicate-invoice guard)',async()=>{
    localStorage.setItem(draftKey,JSON.stringify({v:1,at:new Date().toISOString(),period:{start:'2020-01-01',end:'2020-02-01'},due:'2020-02-10',edits:{},mode:'amount',discount:'0',saved:{id:draft,facts:{}},editing:false}));
    await start(fake({confirmedInitially:true}));await click('اختيار الأسرة');
    await act(async()=>{await new Promise(r=>setTimeout(r,30));});
    expect(host.textContent).toContain('اتصدرت من مكان آخر');
    expect(host.textContent).toContain(invoice); // رقم الفاتورة الجاهزة
    expect(button('معاينة الفاتورة')).toBeUndefined(); // ممنوع فورم فاضي لنفس الأسرة
    expect(localStorage.getItem(draftKey)).toBeNull();
  });
  it('restore then save a server draft WITHOUT new edits persists the saved id locally (A2: no second draft after refresh)',async()=>{
    localStorage.setItem(draftKey,JSON.stringify({v:1,at:new Date().toISOString(),period:{start:'2020-01-01',end:'2020-02-01'},due:'2020-02-10',edits:{[first]:{amount:'40.00',source:'manual',discountMode:'amount',discountValue:'0'}},mode:'amount',discount:'0',saved:null,editing:true}));
    await start();await click('اختيار الأسرة');
    await click('معاينة الفاتورة'); // من غير أي تعديل جديد — dirty لسه false
    await click('حفظ كمسودة');
    const stored=JSON.parse(localStorage.getItem(draftKey)??'null');
    expect(stored?.saved?.id).toBe(draft); // قبل الإصلاح كان بيفضل saved:null ويخلق مسودة تانية بعد التحديث
  });
  it('blocked storage never crashes the form (D11)',async()=>{
    vi.stubGlobal('localStorage',{getItem:()=>{throw new Error('blocked');},setItem:()=>{throw new Error('blocked');},removeItem:()=>{},clear:()=>{},key:()=>null,length:0});
    await start();await click('اختيار الأسرة');await choose(0);
    expect(host.querySelectorAll('input[type=checkbox]:checked')).toHaveLength(1);
  });
  it('QA-I40: a failed confirm shows the reason, keeps the wizard open, and the draft resumes after a refresh',async()=>{
    const fetch=fake({confirmStatus:409,confirmMessage:'invoice period already issued'}); // نفس فشل الـ QA: حارس التداخل 409
    await start(fetch);await click('اختيار الأسرة');await choose(0);await pickDate('تاريخ الاستحقاق',currentPeriod().end);await click('معاينة الفاتورة');await click('حفظ كمسودة');await click('تأكيد وإصدار');
    expect(host.textContent).toContain('فترة متداخلة'); // السبب ظاهر — مفيش قفل صامت
    expect(button('تأكيد وإصدار')).toBeTruthy(); // الويزارد فاضل مفتوح على المسودة المحفوظة
    expect(localStorage.getItem(draftKey)).not.toBeNull(); // المسودة المحلية متمسحتش
    await refresh(); // إعادة فتح الويزارد بعد الفشل = مسار استكمال
    // قرار 5 ديسمبر: مفيش استرجاع تلقائي لآخر أسرة، فبعد الريفريش الشاشة بتبدأ باختيار الأسرة —
    // والمسودة المحفوظة لسه على الجهاز ومربوطة بـ(saved.id) بتاع الخادم.
    expect(host.textContent).toContain('اختيار الأسرة');
    expect(host.querySelectorAll('input[type=checkbox]:checked')).toHaveLength(0);
    const stored=JSON.parse(localStorage.getItem(draftKey)??'null');expect(stored?.saved?.id).toBe(draft);
    expect(fetch.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(2); // حفظ + تأكيد بس — مفيش مسودة تانية اتخلقت بعد الريفريش
  });
});

// QA 5 ديسمبر: أسرة واحدة في الستيدج معرّفها مش ULID (صف اختبار) كانت بتخلي شاشة إصدار الفاتورة «غير متاحة» للمالك كله.
it('صف أسرة بمعرّف غير صالح بيتشال من الاختيار ومش بيسقّط الشاشة',async()=>{
  localStorage.clear();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('crypto',{randomUUID:vi.fn().mockReturnValue(uuid1)});
  const host=document.createElement('div');document.body.append(host);const root=createRoot(host);
  vi.stubGlobal('fetch',fake({badFamilyId:true}));
  await act(async()=>root.render(<PageTitleProvider route="فاتورة مبيعات"><IssueInvoice me={actor('admin')}/></PageTitleProvider>));
  expect(host.textContent).not.toContain('غير متاحة');
  expect(host.textContent).toContain(detail.family.parent_name);
  await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();
});
