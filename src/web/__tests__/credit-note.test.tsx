import { act } from 'react';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { canOpenPage } from '../access';
import { Navigation } from '../Navigation';
import type { Me,Role } from '../api';
import { CreditNotes } from '../../modules/billing/ui/credit-note/CreditNotes';
import { Money } from '../../modules/billing/ui/credit-note/CorrectionPreview';
import { listChoices,createNote,postCorrection,getPreview,readNote,cancelNote } from '../../modules/billing/ui/credit-note/client';
import { intentValid,previewValid } from '../../modules/billing/ui/credit-note/validation';
import type { InvoiceChoice,Intent,Preview,Reason,Note } from '../../modules/billing/ui/credit-note/types';
import { moneyText } from '../../modules/billing/ui/money';
const id=(suffix:string)=>'01ARZ3NDEKTSV4RRFFQ69G5F'+suffix.padStart(2,'A');
const invoice=id('AV'),paidInvoice=id('AW'),family=id('AX'),draft=id('AY'),paidDraft=id('AZ'),noteId=id('B0'),journal=id('B1');
const token='fictional_preview_payload.fictional_signature',uuid='12345678-1234-4234-8234-123456789abc';
const actor=(role:Role):Me=>({user:{id:'fictional-'+role,name:'تجريبي',username:'fake',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const reasons:Reason[]=[{code:'correction',label:'تصحيح تجريبي'},{code:'custom_reason',label:'سبب معتمد تجريبي'}];
const row:InvoiceChoice={id:invoice,family_id:family,family_name:'أسرة تجريبية أولى',status:'open',currency:'USD',total:9000,period_start:'2026-11-01',period_end:'2026-12-01',draft_id:draft,void_allowed:true,credit_allowed:true,creditable_amount:9000};
const paid:InvoiceChoice={...row,id:paidInvoice,family_name:'أسرة تجريبية ثانية',status:'partial',draft_id:paidDraft,void_allowed:false,creditable_amount:8000};
const intent=(operation:'void'|'credit'):Intent=>({operation,invoice_id:operation==='void'?invoice:paidInvoice,draft_id:operation==='void'?draft:paidDraft,currency:'USD',amount:operation==='void'?9000:5000,reason_code:'correction'});
function fixture(i:Intent,note:string|null=null):Preview{
  const line=(account:string,label:string,role:Preview['lines'][number]['role'],debit:number,credit:number,reversal:string|null=null)=>({account_id:id(account),account_label:label,category_version_id:null,reverses_line_id:reversal,role,currency:i.currency,debit,credit});
  return {...i,note_id:note,posting_date:'2026-11-27',preview_token:token,debt_reduction:i.operation==='credit'?3000:null,credit_amount:i.operation==='credit'?2000:null,lines:i.operation==='void'?[line('B2','إيراد الرسوم',null,10000,0,id('B5')),line('B3','المديونية',null,0,9000,id('B6')),line('B4','الخصم',null,0,1000,id('B7'))]:[line('B2','مردودات', 'returns',5000,0),line('B3','المديونية','receivable',0,3000),line('B4','رصيد الأسرة','family_credit',0,2000)]};
}
const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
function fake(options:{rows?:InvoiceChoice[];reasonCatalog?:Reason[]|null;listStatus?:number;holdList?:Promise<void>;previewStatus?:number;badPreview?:'currency'|'unbalanced'|'missing'|'identity';writeStatus?:number;holdWrite?:Promise<void>;uncertain?:boolean;conflictDetail?:string}={}){
  let n:Note|null=null;
  return vi.fn(async(url:string,init?:RequestInit)=>{
    const u=new URL(url,'https://fictional.invalid'),method=init?.method;
    if(u.pathname==='/api/billing/correction-invoices'){
      if(options.holdList)await options.holdList;if(options.listStatus===0)throw new Error('FICTIONAL_PRIVATE');if(options.listStatus)return response({},options.listStatus);
      return response({rows:options.rows??[row,paid],next_cursor:null,credit_reasons:options.reasonCatalog===undefined?reasons:options.reasonCatalog});
    }
    if(u.pathname.endsWith('/preview')&&method==='GET'){
      if(options.previewStatus)return response({error:{code:'conflict',message:options.conflictDetail??'FICTIONAL_PRIVATE'}},options.previewStatus);
      const i=intent(u.searchParams.get('operation')==='void'?'void':'credit'),p=fixture({...i,reason_code:u.searchParams.get('reason_code')??''},u.searchParams.get('credit_note_id'));
      if(options.badPreview==='currency')p.lines[0]!.currency='EGP';
      if(options.badPreview==='unbalanced')p.lines[0]!.debit++;
      if(options.badPreview==='missing')return response({...p,lines:p.lines.map((l,j)=>j===0?{...l,debit:null}:l)});
      if(options.badPreview==='identity')p.invoice_id=id('B8');
      return response(p);
    }
    if(u.pathname==='/api/billing/credit-notes'&&method==='POST'){
      if(options.holdWrite)await options.holdWrite;
      const i=intent('credit');n={id:noteId,invoice_id:i.invoice_id,currency:i.currency,amount:i.amount,reason_code:i.reason_code,status:'draft',version:1,debt_reduction:0,credit_amount:0,journal_id:null};
      return response({credit_note_id:noteId});
    }
    if(u.pathname==='/api/billing/credit-notes/'+noteId&&method==='GET')return response(n);
    if(u.pathname==='/api/billing/credit-notes/'+noteId+'/confirm'&&method==='POST'){
      if(options.writeStatus)return response({error:{code:'conflict',message:options.conflictDetail??'FICTIONAL_PRIVATE'}},options.writeStatus);
      if(!n)return response({},409);n={...n,status:'confirmed',version:2,debt_reduction:3000,credit_amount:2000,journal_id:journal};
      if(options.uncertain)throw new Error('FICTIONAL_PRIVATE');
      return response({credit_note_id:noteId,debt_reduction:3000,credit_amount:2000,journal_id:journal});
    }
    if(u.pathname==='/api/billing/credit-notes/'+noteId+'/cancel'&&method==='POST'){if(!n)return response({},409);n={...n,status:'cancelled',version:2};return response({credit_note_id:noteId});}
    if(u.pathname==='/api/billing/invoice-drafts/'+draft+'/void'&&method==='POST'){
      if(options.holdWrite)await options.holdWrite;if(options.writeStatus)return response({error:{code:'conflict',message:options.conflictDetail??'FICTIONAL_PRIVATE'}},options.writeStatus);if(options.uncertain)throw new Error('FICTIONAL_PRIVATE');
      return response({invoice_id:invoice,draft_id:null});
    }
    return response({},404);
  });
}
describe('invoice correction pilot',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('crypto',{randomUUID:()=>uuid});host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  const buttons=(label:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).filter(b=>b.textContent===label),button=(label:string)=>buttons(label)[0];
  const click=async(label:string,index=0)=>{const b=buttons(label)[index];expect(b).toBeTruthy();await act(async()=>b!.click());};
  const select=async(label:string,value:string)=>{const el=Array.from(host.querySelectorAll('label')).find(l=>l.textContent?.startsWith(label))?.querySelector('select');expect(el).toBeTruthy();await act(async()=>{el!.value=value;el!.dispatchEvent(new Event('change',{bubbles:true}));});};
  const amount=async(value:string)=>{const el=host.querySelector<HTMLInputElement>('input[inputmode=decimal]')!;expect(el).toBeTruthy();await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});};
  const posts=(fetch:ReturnType<typeof fake>)=>fetch.mock.calls.filter(c=>c[1]?.method==='POST');
  async function start(fetch=fake(),index=0){vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<CreditNotes me={actor('admin')}/>));await click('اختيار الفاتورة',index);return fetch;}
  async function prepared(fetch=fake(),kind:'void'|'credit'='void'){await start(fetch,kind==='void'?0:1);await select('سبب التصحيح','correction');if(kind==='credit')await amount('50.00');await click('معاينة القيد');return fetch;}
  it.each(['owner','admin','marketing','sales','coordinator','teacher'] as const)('gates navigation for %s',async role=>{
    const me=actor(role),fetch=fake();vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<Navigation me={me} page="home" onNavigate={vi.fn()} onLogout={vi.fn()}/>));expect(Boolean(button('الإلغاء والإشعارات الدائنة'))).toBe(role==='owner'||role==='admin');expect(canOpenPage(me,'creditNote')).toBe(role==='owner'||role==='admin');expect(fetch).not.toHaveBeenCalled();
  });
  it.each(['billing.read','billing.recordPayment'])('denies missing %s before any HTTP operation',async key=>{
    const me=actor('admin');me.permissions=me.permissions.filter(p=>p!==key);const fetch=fake();vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<CreditNotes me={me}/>));expect(host.querySelector('.correction-unavailable')).not.toBeNull();expect(canOpenPage(me,'creditNote')).toBe(false);await expect(listChoices(me,new AbortController().signal)).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();
  });
  it('denies sales direct writes despite the payment grant',async()=>{
    const me=actor('sales'),fetch=fake(),i=intent('credit'),signal=new AbortController().signal;expect(me.permissions).toContain('billing.recordPayment');me.permissions.push('billing.read');vi.stubGlobal('fetch',fetch);await expect(createNote(me,i,paid,reasons,uuid,signal)).rejects.toMatchObject({status:403});await expect(postCorrection(me,intent('void'),fixture(intent('void')),null,signal)).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();
  });
  it.each([403,404,0])('does not turn unavailable list into empty data (%s)',async listStatus=>{
    const fetch=fake({listStatus});vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<CreditNotes me={actor('admin')}/>));expect(host.querySelector('.correction-unavailable')).not.toBeNull();expect(host.textContent).not.toContain('لا توجد فواتير');expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(posts(fetch)).toHaveLength(0);
  });
  it('shows loading then real empty state',async()=>{
    let release!:()=>void;const holdList=new Promise<void>(resolve=>{release=resolve;}),fetch=fake({holdList,rows:[]});vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<CreditNotes me={actor('admin')}/>));expect(host.textContent).toContain('جاري التحميل');expect(host.querySelector('.correction-loading')).not.toBeNull();await act(async()=>release());expect(host.textContent).toContain('لا توجد فواتير مرحلة');expect(host.querySelector('.correction-empty')).not.toBeNull();expect(host.querySelector('.correction-unavailable')).toBeNull();
  });
  it('renders missing numeric facts unavailable and never enables correction',async()=>{
    const fetch=fake({rows:[{...row,total:null,currency:null,creditable_amount:null}]});vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<CreditNotes me={actor('admin')}/>));expect(host.textContent).toContain('غير متاح');expect(host.textContent).not.toContain(moneyText(0,'USD'));expect(button('اختيار الفاتورة')?.disabled).toBe(true);expect(posts(fetch)).toHaveLength(0);
  });
  it('keeps the amount field focused across ordinary edits and uses the edited amount in preview',async()=>{
    const fetch=await start(fake(),1);await select('سبب التصحيح','correction');
    const el=host.querySelector<HTMLInputElement>('input[inputmode=decimal]')!;expect(el).toBeTruthy();await act(async()=>el.focus());expect(document.activeElement).toBe(el);
    for(const v of ['5','50.00']){await amount(v);expect(el.value).toBe(v);expect(document.activeElement).toBe(el);expect(host.querySelector('input[inputmode=decimal]')).toBe(el);}
    await click('معاينة القيد');expect(host.querySelector('.correction-preview')?.textContent).toContain(moneyText(5000,'USD'));expect(posts(fetch)).toHaveLength(0);
  });
  it('focuses edit, preview, return and credit receipt with named required amount and limit description',async()=>{
    const fetch=fake();vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<CreditNotes me={actor('admin')}/>));
    expect(host.querySelector('.correction-screen')?.getAttribute('dir')).toBe('rtl');expect(button('اختيار الفاتورة')?.getAttribute('aria-label')).toContain('اختيار الفاتورة — ');await click('اختيار الفاتورة',1);
    expect(document.activeElement?.textContent).toBe('٢ · تحديد التصحيح والسبب');const el=host.querySelector<HTMLInputElement>('input[inputmode=decimal]')!;expect(el.required).toBe(true);expect(el.dir).toBe('ltr');expect(el.labels?.length).toBe(1);expect(document.getElementById(el.getAttribute('aria-describedby')!)?.textContent).toContain('الحد المتاح للإشعار الدائن');expect(host.querySelector<HTMLSelectElement>('select[required]')).not.toBeNull();
    await select('سبب التصحيح','correction');await amount('50.00');await click('معاينة القيد');expect(document.activeElement?.textContent).toBe('٣ · المعاينة والتأكيد');await click('رجوع للتعديل');expect(document.activeElement?.textContent).toBe('٢ · تحديد التصحيح والسبب');await click('معاينة القيد');await click('حفظ مسودة إشعار دائن');expect(document.activeElement?.textContent).toBe('٣ · المعاينة والتأكيد');await click('تأكيد الإشعار الدائن');expect(document.activeElement?.textContent).toBe('تم تأكيد الإشعار الدائن');await click('عودة إلى الفواتير');expect(document.activeElement?.textContent).toBe('١ · اختيار فاتورة مرحلة');expect(Array.from(host.querySelectorAll<HTMLElement>('[tabindex]')).every(el=>el.tabIndex<=0)).toBe(true);expect(posts(fetch)).toHaveLength(2);
  });
  it('requires reason before preview and shows invoice IDs only in details',async()=>{
    const fetch=await start();expect(host.querySelector('.correction-panel details .correction-id')?.textContent).toBe(invoice);expect(host.querySelector('details')?.hasAttribute('open')).toBe(false);await click('معاينة القيد');expect(host.textContent).toContain('اختر السبب');expect(fetch.mock.calls.some(c=>c[0].includes('/preview'))).toBe(false);expect(posts(fetch)).toHaveLength(0);
  });
  it('voids a discounted invoice only after exact balanced gross journal preview and one explicit confirm',async()=>{
    let release!:()=>void;const holdWrite=new Promise<void>(resolve=>{release=resolve;}),fetch=await prepared(fake({holdWrite}));expect(posts(fetch)).toHaveLength(0);expect(host.querySelector('.correction-preview')?.textContent).toContain(moneyText(10000,'USD'));expect(host.querySelector('.correction-preview')?.textContent).toContain(moneyText(9000,'USD'));expect(host.querySelector('.correction-preview')?.textContent).toContain(moneyText(1000,'USD'));
    await act(async()=>{button('تأكيد إلغاء الفاتورة')!.click();button('تأكيد إلغاء الفاتورة')!.click();});expect(button('تأكيد إلغاء الفاتورة')?.disabled).toBe(true);expect(posts(fetch)).toHaveLength(1);expect(posts(fetch)[0]?.[0]).toBe('/api/billing/invoice-drafts/'+draft+'/void');expect(JSON.parse(String(posts(fetch)[0]?.[1]?.body))).toEqual({reason_code:'correction',preview_token:token,idempotency_key:uuid});
    await act(async()=>release());expect(host.querySelector('.correction-receipt')?.textContent).toContain('تم إلغاء الفاتورة');expect(host.querySelector('select')).toBeNull();expect(button('تأكيد إلغاء الفاتورة')).toBeUndefined();
  });
  it('uses separate credit draft and final confirmation with exact split, no cash refund and stable UUID',async()=>{
    const fetch=await start(fake(),1);expect(host.querySelector('option[value=void]')).toBeNull();await select('سبب التصحيح','correction');await amount('50.00');await click('معاينة القيد');expect(host.textContent).toContain(moneyText(5000,'USD'));expect(posts(fetch)).toHaveLength(0);expect(button('تأكيد الإشعار الدائن')).toBeUndefined();
    await act(async()=>{button('حفظ مسودة إشعار دائن')!.click();button('حفظ مسودة إشعار دائن')!.click();});expect(posts(fetch)).toHaveLength(1);expect(JSON.parse(String(posts(fetch)[0]?.[1]?.body))).toEqual({invoice_id:paidInvoice,amount:5000,currency:'USD',reason_code:'correction',idempotency_key:uuid});
    expect(fetch.mock.calls.some(c=>c[0]==='/api/billing/credit-notes/'+noteId&&c[1]?.method==='GET')).toBe(true);expect(fetch.mock.calls.some(c=>c[0].includes('credit_note_id='+noteId))).toBe(true);expect(host.querySelector('.correction-preview')?.textContent).toContain(moneyText(3000,'USD'));expect(host.querySelector('.correction-preview')?.textContent).toContain(moneyText(2000,'USD'));
    await click('تأكيد الإشعار الدائن');expect(posts(fetch)).toHaveLength(2);expect(JSON.parse(String(posts(fetch)[1]?.[1]?.body))).toEqual({preview_token:token});expect(host.querySelector('.correction-receipt')?.textContent).toContain('تم تأكيد الإشعار الدائن');expect(host.textContent).toContain('لم يتم رد مبلغ نقدي');expect(host.querySelector('input')).toBeNull();
  });
  it('refuses zero, over-cap and missing amounts and requires server reasons for credit',async()=>{
    const fetch=await start(fake(),1);await select('سبب التصحيح','correction');
    for(const value of ['', '0','-0','81.00','1.001']){await amount(value);await click('معاينة القيد');expect(button('حفظ مسودة إشعار دائن')).toBeUndefined();}
    expect(posts(fetch)).toHaveLength(0);expect(fetch.mock.calls.some(c=>c[0].includes('/preview'))).toBe(false);
    vi.stubGlobal('fetch',fake({rows:[paid],reasonCatalog:null}));await act(async()=>{root.render(<CreditNotes me={actor('owner')}/>);});expect(button('اختيار الفاتورة')?.disabled).toBe(true);expect(host.textContent).toContain('أسباب الإشعار الدائن غير متاحة');
  });
  it.each(['currency','unbalanced','missing','identity'] as const)('rejects malformed preview (%s) without writes',async badPreview=>{
    const fetch=await prepared(fake({badPreview}));expect(host.querySelector('.correction-unavailable')).not.toBeNull();expect(button('تأكيد إلغاء الفاتورة')).toBeUndefined();expect(posts(fetch)).toHaveLength(0);
  });
  it.each([403,404])('blocks confirmation when preview route is unavailable (%s)',async previewStatus=>{
    const fetch=await prepared(fake({previewStatus}));expect(host.querySelector('.correction-unavailable')).not.toBeNull();expect(button('تأكيد إلغاء الفاتورة')).toBeUndefined();expect(posts(fetch)).toHaveLength(0);
  });
  it('shows an eligibility conflict during preview without enabling a write',async()=>{
    const fetch=await prepared(fake({previewStatus:409}));expect(host.querySelector('.correction-error')).not.toBeNull();expect(host.textContent).toContain('المعاينة غير ممكنة');expect(button('تأكيد إلغاء الفاتورة')).toBeUndefined();expect(posts(fetch)).toHaveLength(0);
  });
  it.each([['preview expired; preview again','انتهت صلاحية المعاينة'],['preview changed; preview again','تغيرت بيانات المعاينة'],['correction accounting period locked','الفترة المحاسبية مغلقة'],['creditable balance exceeded','المبلغ يتجاوز الرصيد المتاح']] as const)('maps actual correction conflict %s',async(conflictDetail,copy)=>{
    const fetch=await prepared(fake({writeStatus:409,conflictDetail}),'credit');await click('حفظ مسودة إشعار دائن');await click('تأكيد الإشعار الدائن');expect(host.textContent).toContain(copy);expect(button('تأكيد الإشعار الدائن')?.disabled).toBe(true);expect(posts(fetch)).toHaveLength(2);
  });
  it('rejects an old single-segment preview token',()=>{
    const i=intent('void');expect(previewValid({...fixture(i),preview_token:'fictional_preview_token_123'},i,null)).toBe(false);expect(previewValid(fixture(i),i,null)).toBe(true);
  });
  it('renders exact neutral Arabic for unknown 409 without leaking raw server detail',async()=>{
    const raw='FICTIONAL_PRIVATE_UNKNOWN_409',fetch=await prepared(fake({writeStatus:409,conflictDetail:raw}),'credit');await click('حفظ مسودة إشعار دائن');await click('تأكيد الإشعار الدائن');expect(host.textContent).toContain('تعذر إكمال العملية بسبب تعارض في السجل. راجع الحالة وأعد المعاينة قبل المحاولة.');expect(host.textContent).not.toContain(raw);expect(button('تأكيد الإشعار الدائن')?.disabled).toBe(true);expect(host.querySelector('.correction-receipt')).toBeNull();expect(posts(fetch)).toHaveLength(2);
  });
  it('shows safe conflict and requires a fresh preview before retry',async()=>{
    const fetch=await prepared(fake({writeStatus:409}));await click('تأكيد إلغاء الفاتورة');expect(host.querySelector('.correction-error')).not.toBeNull();expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(button('تأكيد إلغاء الفاتورة')?.disabled).toBe(true);expect(host.querySelector('.correction-receipt')).toBeNull();await click('إعادة المعاينة');expect(button('تأكيد إلغاء الفاتورة')?.disabled).toBe(false);expect(posts(fetch)).toHaveLength(1);
  });
  it.each([403,404])('shows unavailable for denied/missing write route (%s)',async writeStatus=>{
    const fetch=await prepared(fake({writeStatus}));await click('تأكيد إلغاء الفاتورة');expect(host.querySelector('.correction-unavailable')).not.toBeNull();expect(button('تأكيد إلغاء الفاتورة')?.disabled).toBe(true);expect(posts(fetch)).toHaveLength(1);
  });
  it('blocks retries after unknown void outcome',async()=>{
    const fetch=await prepared(fake({uncertain:true}));await click('تأكيد إلغاء الفاتورة');expect(host.textContent).toContain('نتيجة الكتابة غير مؤكدة');expect(button('تأكيد إلغاء الفاتورة')?.disabled).toBe(true);expect(button('رجوع للتعديل')?.disabled).toBe(true);expect(host.querySelector('.correction-receipt')).toBeNull();expect(posts(fetch)).toHaveLength(1);
  });
  it('recovers confirmed credit by read only after unknown response',async()=>{
    const fetch=await prepared(fake({uncertain:true}),'credit');await click('حفظ مسودة إشعار دائن');await click('تأكيد الإشعار الدائن');expect(button('تأكيد الإشعار الدائن')?.disabled).toBe(true);await click('مراجعة حالة الإشعار من الخادم');expect(host.querySelector('.correction-receipt')).not.toBeNull();expect(host.textContent).toContain('القيم التالية هي المسجلة فعليًا');expect(posts(fetch)).toHaveLength(2);
  });
  it('cancels draft without confirming a journal',async()=>{
    const fetch=await prepared(fake(),'credit');await click('حفظ مسودة إشعار دائن');await click('تأكيد إلغاء المسودة');expect(host.textContent).toContain('تم إلغاء مسودة الإشعار الدائن');expect(posts(fetch).map(c=>c[0])).toEqual(['/api/billing/credit-notes','/api/billing/credit-notes/'+noteId+'/cancel']);
  });
  it('denies all direct read/write adapter operations to sales and hides the screen actions after role change',async()=>{
    const fetch=await prepared(fake(),'credit'),me=actor('sales'),i=intent('credit'),signal=new AbortController().signal;
    const n:Note={id:noteId,invoice_id:i.invoice_id,currency:i.currency,amount:i.amount,reason_code:i.reason_code,status:'draft',version:1,debt_reduction:0,credit_amount:0,journal_id:null};
    me.permissions.push('billing.read');await act(async()=>root.render(<CreditNotes me={me}/>));expect(host.querySelector('.correction-unavailable')).not.toBeNull();expect(button('حفظ مسودة إشعار دائن')).toBeUndefined();expect(button('تأكيد الإشعار الدائن')).toBeUndefined();
    fetch.mockClear();
    await expect(listChoices(me,signal)).rejects.toMatchObject({status:403});await expect(getPreview(me,i,paid,reasons,null,signal)).rejects.toMatchObject({status:403});await expect(createNote(me,i,paid,reasons,uuid,signal)).rejects.toMatchObject({status:403});await expect(readNote(me,i,noteId,signal)).rejects.toMatchObject({status:403});await expect(cancelNote(me,i,n,signal)).rejects.toMatchObject({status:403});await expect(postCorrection(me,i,fixture(i,noteId),n,signal)).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();
  });
  it('maps confirmation 400 to specific credit validation and blocks retry until review',async()=>{
    const fetch=await prepared(fake({writeStatus:400}),'credit');await click('حفظ مسودة إشعار دائن');await click('تأكيد الإشعار الدائن');expect(host.textContent).toContain('سقف مبلغ الإشعار الدائن');expect(host.textContent).not.toContain('الفترة المحاسبية مقفلة');expect(host.textContent).not.toContain('FICTIONAL_PRIVATE');expect(button('تأكيد الإشعار الدائن')?.disabled).toBe(true);expect(host.querySelector('.correction-receipt')).toBeNull();expect(posts(fetch)).toHaveLength(2);
  });
  it('keeps locked period, stale preview or changed creditable balance as 409 and rereads the note before another confirmation',async()=>{
    const fetch=await prepared(fake({writeStatus:409}),'credit');await click('حفظ مسودة إشعار دائن');await click('تأكيد الإشعار الدائن');expect(host.textContent).toContain('تعارض في السجل');expect(host.textContent).not.toContain('الفترة المحاسبية مغلقة');expect(host.textContent).not.toContain('سقف مبلغ الإشعار الدائن');expect(button('تأكيد الإشعار الدائن')?.disabled).toBe(true);expect(button('تأكيد إلغاء المسودة')?.disabled).toBe(true);
    const reads=()=>fetch.mock.calls.filter(c=>c[0]==='/api/billing/credit-notes/'+noteId&&c[1]?.method==='GET').length;const before=reads();await click('إعادة المعاينة');expect(reads()).toBe(before+1);expect(button('تأكيد الإشعار الدائن')?.disabled).toBe(false);expect(posts(fetch)).toHaveLength(2);
  });
  it.each(['confirmed','cancelled'] as const)('rejects terminal local note %s as conflict without another write',async status=>{
    const fetch=fake(),me=actor('admin'),i=intent('credit'),signal=new AbortController().signal,n:Note={id:noteId,invoice_id:i.invoice_id,currency:i.currency,amount:i.amount,reason_code:i.reason_code,status,version:2,debt_reduction:status==='confirmed'?3000:0,credit_amount:status==='confirmed'?2000:0,journal_id:status==='confirmed'?journal:null};
    vi.stubGlobal('fetch',fetch);await expect(postCorrection(me,i,fixture(i,noteId),n,signal)).rejects.toMatchObject({status:409,code:'conflict'});await expect(cancelNote(me,i,n,signal)).rejects.toMatchObject({status:409,code:'conflict'});expect(fetch).not.toHaveBeenCalled();
  });
  it('keeps preview 400 distinct from conflict and unavailable',async()=>{
    const fetch=await prepared(fake({previewStatus:400}),'credit');expect(host.querySelector('.correction-error')).not.toBeNull();expect(host.querySelector('.correction-unavailable')).toBeNull();expect(host.textContent).toContain('سقف مبلغ الإشعار الدائن');expect(button('حفظ مسودة إشعار دائن')).toBeUndefined();expect(posts(fetch)).toHaveLength(0);
  });
  it('renders only explicit valid minor amounts including real zero and never renders invalid or missing values as zero',async()=>{
    await act(async()=>root.render(<>{[null,undefined,-0,1.5,-1,Number.MAX_SAFE_INTEGER+1,0,1].map((v,index)=><Money key={index} amount={v} currency="USD"/>)}<Money amount={100} currency={null}/></>));
    const values=Array.from(host.querySelectorAll('bdi')).map(x=>x.textContent);expect(values).toEqual(['غير متاح','غير متاح','غير متاح','غير متاح','غير متاح','غير متاح',moneyText(0,'USD'),moneyText(1,'USD'),'غير متاح']);
  });
  it('uses RTL card markup with long names and full identifiers in collapsed details at a narrow container width',async()=>{
    const name='أسرة تجريبية طويلة جدًا '.repeat(20),fetch=fake({rows:[{...row,family_name:name}]});host.style.width='390px';vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<CreditNotes me={actor('admin')}/>));expect(host.querySelector('.correction-screen')?.getAttribute('dir')).toBe('rtl');expect(host.querySelector('.correction-grid article.correction-card h4')?.textContent).toBe(name.trim());expect(host.querySelector('table')).toBeNull();expect(host.querySelector('details')?.open).toBe(false);expect(host.querySelector('details bdi')?.textContent).toBe(invoice);expect(host.querySelector('details bdi')?.getAttribute('dir')).toBe('ltr');
    await click('اختيار الفاتورة');await select('سبب التصحيح','correction');await click('معاينة القيد');expect(host.querySelectorAll('.correction-preview article.correction-card')).toHaveLength(3);expect(host.querySelector('table')).toBeNull();expect(posts(fetch)).toHaveLength(0);
  });
  it('rejects negative zero, unsafe amounts, mixed currency and inconsistent credit splits at validation boundary',()=>{
    const i=intent('credit'),p=fixture(i);expect(intentValid(i,paid,reasons)).toBe(true);expect(intentValid({...i,amount:-0},paid,reasons)).toBe(false);expect(intentValid({...i,amount:Number.MAX_SAFE_INTEGER+1},paid,reasons)).toBe(false);expect(intentValid({...i,currency:'EGP'},paid,reasons)).toBe(false);
    expect(previewValid(p,i,null)).toBe(true);expect(previewValid({...p,lines:p.lines.map((l,j)=>j===0?{...l,credit:-0}:l)},i,null)).toBe(false);expect(previewValid({...p,credit_amount:1999},i,null)).toBe(false);expect(previewValid({...p,lines:p.lines.map((l,j)=>j===0?{...l,currency:'EGP'}:l)},i,null)).toBe(false);
  });
});
