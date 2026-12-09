import { act, useState } from 'react';
import { chooseSearchOption } from './helpers/search-select';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { Payroll } from '../../modules/billing/ui/Payroll';
import { canManagePayroll,canReadOwnPayroll,createPayrollDraft,revisePayrollDraft,confirmPayrollDraft,cancelPayrollDraft,payrollDetail,draftAttempt,listOwnPayroll,listPayroll,parsePayrollInput,type PayrollFacts,type PayrollRow,type ConfirmBlock } from '../../modules/billing/ui/payroll-client';
import { cairoToday } from '../../shared/time';
import { moneyText } from '../../modules/billing/ui/money';
import { canOpenPage } from '../access';
import { SECTIONS, visibleItems } from '../shell/sections';
import type { Me,Role } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { pickDay } from './date-picker-helpers';
const teacherId='01ARZ3NDEKTSV4RRFFQ69G5FAV',otherId='01ARZ3NDEKTSV4RRFFQ69G5FAW',id='01ARZ3NDEKTSV4RRFFQ69G5FAX',journal='01ARZ3NDEKTSV4RRFFQ69G5FAY',key='00000000-0000-4000-8000-000000000001';
const teacher={id:teacherId,user_id:'fake-teacher',name:'مدرس تجريبي',gender:'male',subjects:['tajweed'],languages:['ar'],max_weekly_minutes:600,active:true,updated_at:'2026-01-01T12:00:00.000Z'};
const me=(role:Role):Me=>({user:{id:'fake-'+role,name:'حساب تجريبي',username:'fake',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const facts:PayrollFacts={teacher_id:teacherId,category_code:'salary',period_start:'2026-01-01',period_end:'2026-01-31',amount:450001,currency:'EGP'};
const draft:PayrollRow={...facts,payroll_id:id,version:1,status:'draft',category_label:'أجور المدرسين',posting_date:null,paid_amount:0,outstanding:0};
const confirmed:PayrollRow={...draft,version:2,status:'confirmed',posting_date:facts.period_end,paid_amount:100,outstanding:facts.amount-100};
const response=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>{resolve=r;});return {promise,resolve};}
describe('manual payroll pilot (proposed routes, fake transport)',()=>{
  let host:HTMLDivElement,root:Root,rows:PayrollRow[],current:PayrollRow,block:ConfirmBlock|null,transport:ReturnType<typeof vi.fn<(url:string,init?:RequestInit)=>Promise<Response>>>,writeOverride:((path:string,init?:RequestInit)=>Promise<Response>|undefined)|undefined,listFailure:number|'network'|null,profileMissing:boolean;
  const button=(s:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===s);
  async function click(s:string){const b=button(s);expect(b,s).toBeDefined();await act(async()=>b!.click());}
  // م٤: السجل المفتوح مسار — الشل المصغّر بيحمل الـrecord وبيغيّره لما الشاشة تطلب فتح سجل.
  function Shell({actor,mode}:{actor:Me;mode:'manage'|'read'|'own'}){const [record,setRecord]=useState<string|undefined>(undefined);return <Payroll me={actor} mode={mode} record={record} onOpen={setRecord} onBack={()=>setRecord(undefined)}/>;}
  async function render(actor:Me=me('admin'),mode:'manage'|'read'|'own'='manage'){await act(async()=>root.render(<Shell key={actor.user.id+mode} actor={actor} mode={mode}/>));}
  const writes=()=>transport.mock.calls.filter(([,init])=>init?.method==='POST'||init?.method==='PATCH');
  const body=(call:(typeof transport.mock.calls)[number])=>JSON.parse(String(call[1]?.body));
  async function change(label:string,value:string){
    // الحقول بقت على TextField/DateField: الليبل مبقاش أب الحقل، فبنوصل للحقل من الليبل نفسه (label.control)
    // والنص بيتقارن من غير نجمة الإلزام.
    const norm=(t:string|null|undefined)=>(t??'').replaceAll('*','').trim();
    const l=Array.from(host.querySelectorAll('label')).find(e=>norm(e.textContent)===label) ?? Array.from(host.querySelectorAll('label')).find(e=>norm(e.textContent).startsWith(label));
    const el=(l as HTMLLabelElement|undefined)?.control ?? l?.querySelector<HTMLInputElement|HTMLSelectElement>('input,select');expect(el,label).toBeDefined();
    // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: التاريخ بقى PICKER — بنفتح التقويم ونضغط اليوم زي الموظف.
    if(el instanceof HTMLButtonElement&&el.hasAttribute('data-date-field')){if(!value){const c=el.closest('.date-field')?.querySelector<HTMLButtonElement>('.date-field-clear');if(c)await act(async()=>c.click());return;}await pickDay(host,el,value);return;}
    if(el instanceof HTMLInputElement&&el.getAttribute('role')==='combobox'){await chooseSearchOption(host,el,value);return;}
    await act(async()=>{const proto=el instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el!.dispatchEvent(new Event('input',{bubbles:true}));el!.dispatchEvent(new Event('change',{bubbles:true}));});
  }
  async function fill(){await change('المدرس',teacherId);await change('تصنيف المصروف','salary');await change('بداية الفترة',facts.period_start);await change('نهاية الفترة / تاريخ الترحيل',facts.period_end);await change('المبلغ','4500.01');await change('العملة','EGP');}
  beforeEach(()=>{
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);rows=[];current=draft;block=null;writeOverride=undefined;listFailure=null;profileMissing=false;
    transport=vi.fn(async(url:string,init?:RequestInit)=>{
      const p=new URL(url,'https://fictional.test').pathname;
      if(p==='/api/teachers')return response({teachers:[teacher]});
      if(p==='/api/teachers/me')return profileMissing?response({error:{code:'not_found'}},404):response({teacher,availability:[]});
      if(p==='/api/billing/payroll/categories')return response({rows:[{code:'salary',label:'أجور المدرسين'}]});
      if(init?.method==='POST'||init?.method==='PATCH'){
        const special=writeOverride?.(p,init);if(special)return special;
        if(p==='/api/billing/payroll'){current=draft;rows=[current];return response({payroll_id:id,version:1});}
        if(p.endsWith('/confirm')){current=confirmed;rows=[current];return response({payroll_id:id,version:2,journal_id:journal});}
        if(p.endsWith('/void')){current={...current,status:'voided',version:3,paid_amount:0,outstanding:0};rows=[current];return response({payroll_id:id,version:3,journal_id:journal});}
        if(p.endsWith('/cancel')){const payload=JSON.parse(String(init.body));current={...current,status:'cancelled',version:payload.expected_version+1};rows=[current];return response({payroll_id:id,version:current.version});}
        if(init.method==='PATCH'){const payload=JSON.parse(String(init.body));current={...draft,...payload.payroll,version:2};rows=[current];return response({payroll_id:id,version:2});}
      }
      if(p==='/api/billing/payroll'||p==='/api/billing/payroll/mine'){
        if(listFailure==='network')throw Error('fictional-network');
        if(listFailure)return response({error:{code:listFailure===403?'forbidden':'not_found',message:'private raw text'}},listFailure);
        return response({rows,next_cursor:null});
      }
      if(p==='/api/billing/payroll/'+id)return response({row:current,confirmation_block:block});
      return response({error:{code:'not_found'}},404);
    });vi.stubGlobal('fetch',transport);vi.stubGlobal('crypto',{randomUUID:vi.fn(()=>key)});
  });
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  it('requires grants and roles, gives teachers own navigation only',async()=>{
    const t=me('teacher'),sales=me('sales'),readOnly={...me('admin'),permissions:['payroll.read','teachers.read']};
    expect(canManagePayroll(me('admin'))).toBe(true);expect(canManagePayroll(t)).toBe(false);expect(canReadOwnPayroll(t)).toBe(true);
    expect(canOpenPage(readOnly,'payroll')).toBe(false);/* بوابة السيرفر (PR) بتشترط billing.recordPayment كمان، فالصفحة بتتبعها بدل ما تفتح وتاخد 403 */expect(canOpenPage(readOnly,'payrollRead')).toBe(false);expect(canOpenPage(sales,'payroll')).toBe(false);
    await render(t);expect(transport).not.toHaveBeenCalled();await expect(listPayroll(t,new AbortController().signal)).rejects.toMatchObject({status:403});await expect(createPayrollDraft(sales,{payroll:facts,idempotency_key:key},new AbortController().signal)).rejects.toMatchObject({status:403});
    // شجرة الشل (sections.ts): المدرس بيشوف «مرتباتي» بس من مجموعة المرتبات — مش «المرتبات» ولا «استحقاقات المدرسين»
    const navLabels=visibleItems(t,SECTIONS.find(s=>s.key==='accounts')!).flatMap(i=>[i.label,...(i.children??[]).map(c=>c.label)]);expect(navLabels).toContain('مرتباتي');expect(navLabels).not.toContain('استحقاقات المدرسين');
    // QA 390/منيو المرتبات (5 ديسمبر): المالك كان بيشوف بند واحد بس — «استحقاقات المدرسين» بقت عرض قراءة مستقل مش بديل.
    const owner=me('owner'),ownerNav=visibleItems(owner,SECTIONS.find(s=>s.key==='accounts')!).flatMap(i=>[i.label,...(i.children??[]).map(c=>c.label)]);expect(ownerNav).toContain('المرتبات');expect(ownerNav).toContain('استحقاقات المدرسين');expect(ownerNav).not.toContain('مرتباتي');expect(navLabels.filter(l=>l==='المرتبات')).toHaveLength(1);expect(transport).not.toHaveBeenCalled();
  });
  it('validates safe exact minor units, currency, future and reversed dates, and stable changed-fact key',()=>{
    const input={...facts,amount:'4500٫01'};expect(parsePayrollInput(input,'2026-01-31')).toEqual(facts);
    for(const amount of ['-0','0','1.001','90071992547409.92','-5'])expect(parsePayrollInput({...input,amount},'2026-01-31')).toBeNull();
    expect(parsePayrollInput({...input,currency:'EUR'},'2026-01-31')).toBeNull();expect(parsePayrollInput({...input,period_end:'2026-02-01'},'2026-01-31')).toBeNull();expect(parsePayrollInput({...input,period_start:'2026-01-31',period_end:'2026-01-01'},'2026-01-31')).toBeNull();
    const make=vi.fn().mockReturnValueOnce(key).mockReturnValueOnce('new-key'),a=draftAttempt(facts,null,make);expect(draftAttempt({...facts},a,make).idempotency_key).toBe(key);expect(draftAttempt({...facts,amount:1},a,make).idempotency_key).toBe('new-key');expect(make).toHaveBeenCalledTimes(2);
  });
  it.each([403,404,'network'] as const)('shows unavailable instead of empty data for %s',async failure=>{
    listFailure=failure;await render();expect(host.textContent).toContain('مش متاح حاليًا');expect(host.textContent).not.toContain('مفيش استحقاقات');expect(host.textContent).not.toContain('private raw text');expect(button('+ إضافة استحقاق')).toBeUndefined();
  });
  it('distinguishes actual empty list from loading and unavailable',async()=>{
    await render();expect(host.textContent).toContain('مفيش استحقاقات');expect(button('+ إضافة استحقاق')).toBeDefined();
  });
  it('renders own rows only and rejects another teacher even if a bad response includes one',async()=>{
    rows=[confirmed];await render(me('teacher'),'own');expect(host.textContent).toContain(moneyText(confirmed.amount,'EGP'));expect(host.textContent).toContain(teacher.name);expect(host.textContent).not.toContain(teacherId);expect(button('+ إضافة استحقاق')).toBeUndefined();expect(transport.mock.calls.some(([url])=>url==='/api/teachers')).toBe(false);
    rows=[confirmed,{...confirmed,payroll_id:journal,teacher_id:otherId}];await click('تحديث');expect(host.textContent).toContain('مش متاح حاليًا');expect(host.textContent).not.toContain(moneyText(confirmed.amount,'EGP'));await expect(listOwnPayroll(me('teacher'),new AbortController().signal)).rejects.toMatchObject({status:404});
  });
  it('shows real paid/remaining per currency, missing teacher and missing amounts without invented zero',async()=>{
    rows=[{...confirmed,teacher_id:otherId,paid_amount:null,outstanding:null}];await render();const card=host.querySelector('.payroll-card')!;expect(card.querySelector('header')?.textContent).toContain('مش متاح');expect(card.querySelector('header')?.textContent).not.toContain(otherId);expect(card.textContent).not.toContain(confirmed.payroll_id);expect(card.querySelector('dl')?.textContent).toContain(moneyText(facts.amount,'EGP'));expect(card.querySelectorAll('dl')[1]?.textContent).toContain('مش متاح');expect(card.querySelectorAll('dl')[1]?.textContent).not.toContain(moneyText(0,'EGP'));
  });
  it('keeps the amount field focused across ordinary edits and uses the edited amount in preview',async()=>{
    await render();await click('+ إضافة استحقاق');await fill();
    const el=host.querySelector<HTMLInputElement>('.payroll-fields input[inputmode=decimal]')!;expect(el).toBeTruthy();await act(async()=>el.focus());expect(document.activeElement).toBe(el);
    for(const v of ['4501','4501.02']){await change('المبلغ',v);expect(el.value).toBe(v);expect(document.activeElement).toBe(el);expect(host.querySelector('.payroll-fields input[inputmode=decimal]')).toBe(el);}
    await click('مراجعة المسودة');expect(host.querySelector('.payroll-review')?.textContent).toContain(moneyText(450102,'EGP'));expect(writes()).toHaveLength(0);
  });
  it('moves focus through list, editor, review and detail with semantic required controls',async()=>{
    rows=[draft];await render();expect(host.querySelector('.payroll-screen')?.getAttribute('dir')).toBe('rtl');expect(host.querySelector('[role=list] [role=listitem]')).not.toBeNull();expect(button('فتح التفاصيل')?.getAttribute('aria-label')).toContain(teacher.name);
    await click('فتح التفاصيل');expect(document.activeElement?.textContent).toBe('تفاصيل الاستحقاق');expect(host.querySelector('[role=listitem]')).toBeNull();await click('العودة للسجل');expect(document.activeElement?.textContent).toBe('سجل الاستحقاقات');
    await click('+ إضافة استحقاق');expect(document.activeElement?.textContent).toBe('استحقاق جديد');// رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: حقول التاريخ بقت أزرار PICKER — بنعدّها مع الحقول، والإلزام بقى aria-required.
    const controls=Array.from(host.querySelectorAll<HTMLInputElement|HTMLSelectElement|HTMLButtonElement>('.payroll-fields input,.payroll-fields select,.payroll-fields button[data-date-field]'));expect(controls).toHaveLength(6);expect(controls.every(el=>(el instanceof HTMLButtonElement?el.getAttribute('aria-required')==='true':el.required)&&el.labels?.length===1)).toBe(true);expect(Array.from(host.querySelectorAll('.payroll-fields .date-field-value')).every(el=>el.getAttribute('dir')==='ltr')).toBe(true);
    // لازم يكون تقويم مش input: على النسخة القديمة العدد ده صفر، فالتست بيمسك العيب.
    expect(host.querySelectorAll('.payroll-fields button[data-date-field]').length).toBeGreaterThan(0);
    // ومفيش كتابة يدوية في حقل التاريخ — القديم كان input[type=date].
    expect([...host.querySelectorAll<HTMLInputElement>('.payroll-fields .date-field input')].filter(i=>i.type!=='time'&&i.type!=='hidden')).toHaveLength(0);
    await fill();await click('مراجعة المسودة');expect(document.activeElement?.textContent).toBe('مراجعة المسودة قبل الحفظ');await click('رجوع للتعديل');expect(document.activeElement?.textContent).toBe('استحقاق جديد');await click('مراجعة المسودة');await click('حفظ المسودة');expect(document.activeElement?.textContent).toBe('تفاصيل الاستحقاق');await click('مراجعة الاعتماد');expect(document.activeElement?.textContent).toBe('تأكيد اعتماد الاستحقاق');await click('اعتماد الاستحقاق');expect(document.activeElement?.textContent).toBe('تفاصيل الاستحقاق');expect(Array.from(host.querySelectorAll<HTMLElement>('[tabindex]')).every(el=>el.tabIndex<=0)).toBe(true);expect(writes()).toHaveLength(2);
  });
  it('requires separate draft review and final confirm with exact amount/currency, then no edit controls',async()=>{
    await render();await click('+ إضافة استحقاق');await fill();await click('مراجعة المسودة');expect(writes()).toHaveLength(0);expect(host.querySelector('.payroll-review')?.textContent).toContain(moneyText(facts.amount,'EGP'));await click('حفظ المسودة');expect(body(writes()[0]!)).toEqual({payroll:facts,idempotency_key:key});expect(writes()).toHaveLength(1);await click('مراجعة الاعتماد');expect(writes()).toHaveLength(1);expect(host.querySelector('.payroll-review')?.textContent).toContain(moneyText(facts.amount,'EGP'));await click('اعتماد الاستحقاق');expect(body(writes()[1]!)).toEqual({payroll_id:id,expected_version:1,deferral_reason:null});expect(button('تعديل المسودة')).toBeUndefined();expect(button('إلغاء المسودة')).toBeUndefined();expect(host.textContent).toContain(moneyText(confirmed.outstanding,'EGP'));
  });
  it('keeps same create key after uncertain response and suppresses duplicate pending submit',async()=>{
    await render();await click('+ إضافة استحقاق');await fill();await click('مراجعة المسودة');const pending=deferred<Response>();writeOverride=()=>pending.promise;const save=button('حفظ المسودة')!;await act(async()=>{save.click();save.click();});expect(writes()).toHaveLength(1);expect(save.disabled).toBe(true);
    await act(async()=>pending.resolve(response({error:{code:'internal'}},500)));expect(host.textContent).toContain('مش مؤكدة');expect(button('رجوع للتعديل')?.disabled).toBe(true);writeOverride=undefined;await click('إعادة نفس الطلب');expect(writes()).toHaveLength(2);expect(body(writes()[1]!)).toEqual(body(writes()[0]!));expect(button('مراجعة الاعتماد')).toBeDefined();
  });
  it.each([{kind:'closed_period'} as const,{kind:'overlap',period_start:'2026-01-20',period_end:'2026-02-01'} as const])('shows designed confirmation block $kind',async b=>{
    rows=[draft];block=b;await render();await click('فتح التفاصيل');expect(button('مراجعة الاعتماد')?.disabled).toBe(true);expect(host.textContent).toContain(b.kind==='closed_period'?'الفترة المحاسبية مقفولة':'20 يناير 2026');expect(writes()).toHaveLength(0);
  });
  it('renders exact neutral Arabic for unknown 409 without leaking raw server detail',async()=>{
    const raw='FICTIONAL_PRIVATE_UNKNOWN_409';await render();await click('+ إضافة استحقاق');await fill();await click('مراجعة المسودة');writeOverride=async()=>response({error:{code:'conflict',message:raw}},409);await click('حفظ المسودة');expect(host.textContent).toContain('تعذر إكمال العملية بسبب تعارض في السجل. حمّل البيانات تاني وحاول.');expect(host.textContent).not.toContain(raw);expect(button('مراجعة الاعتماد')).toBeUndefined();expect(writes()).toHaveLength(1);
  });
  it('reloads actual block after a concurrent conflict without displaying raw error text',async()=>{
    rows=[draft];await render();await click('فتح التفاصيل');await click('مراجعة الاعتماد');writeOverride=async()=>{block={kind:'overlap',period_start:'2026-01-15',period_end:'2026-02-02'};return response({error:{code:'conflict',message:'private raw text'}},409);};await click('اعتماد الاستحقاق');expect(host.textContent).toContain('15 يناير 2026');expect(host.textContent).not.toContain('private raw text');expect(button('مراجعة الاعتماد')?.disabled).toBe(true);
  });
  it('revises draft using expected version and cancels with an explicit reason',async()=>{
    rows=[draft];await render();await click('فتح التفاصيل');await click('تعديل المسودة');await change('المبلغ','5000');await click('مراجعة المسودة');await click('حفظ المسودة');expect(body(writes()[0]!)).toEqual({payroll_id:id,expected_version:1,payroll:{...facts,amount:500000}});
    await click('إلغاء المسودة');await change('سبب الإلغاء','correction');await click('إلغاء المسودة');expect(body(writes()[1]!)).toEqual({payroll_id:id,expected_version:2,reason_code:'correction'});expect(button('تعديل المسودة')).toBeUndefined();
  });

  it('requires billing.recordPayment in addition to payroll.manage for every write and manage entry',async()=>{
    const actor={...me('admin'),permissions:me('admin').permissions.filter(p=>p!=='billing.recordPayment')},s=new AbortController().signal;
    expect(canManagePayroll(actor)).toBe(false);expect(canOpenPage(actor,'payroll')).toBe(false);/* من غير billing.recordPayment السيرفر بيرفض قراءة المرتبات الإدارية (gate PR) — فالصفحة مقفولة */expect(canOpenPage(actor,'payrollRead')).toBe(false);
    await render(actor);expect(button('+ إضافة استحقاق')).toBeUndefined();expect(transport).not.toHaveBeenCalled();
    for(const call of [()=>createPayrollDraft(actor,{payroll:facts,idempotency_key:key},s),()=>revisePayrollDraft(actor,draft,facts,s),()=>confirmPayrollDraft(actor,{row:draft,confirmation_block:null},s),()=>cancelPayrollDraft(actor,draft,'correction',s)])await expect(call()).rejects.toMatchObject({status:403});
    expect(transport).not.toHaveBeenCalled();// عقد Phase F (F5): شاشة القراءة بقت تتبع بوابة السيرفر PR مفتاح بمفتاح — من غير billing.recordPayment الصفحة مقفولة
    // بدل ما تفتح وتجيب 403 جوه التفاصيل. (قبل كده كانت canReadPayroll بتقبل أي أدمن عنده payroll.read بس.)
    rows=[draft];await render(actor,'read');expect(host.textContent).toContain('الصفحة مش متاحة لحسابك.');expect(button('مراجعة الاعتماد')).toBeUndefined();expect(button('تعديل المسودة')).toBeUndefined();expect(button('إلغاء المسودة')).toBeUndefined();
  });
  it('عكس الاعتماد مالك بس: الأدمن بيشوف الزر معطّل بسبب يسمّي المالك، والمالك بيكمّل بسبب إلزامي',async()=>{
    rows=[confirmed];current=confirmed;
    await render(me('admin'));await click('فتح التفاصيل');
    const adminButton=button('مراجعة عكس الاعتماد');expect(adminButton).toBeDefined();expect(adminButton!.disabled).toBe(true);
    expect(host.textContent).toContain('عكس الاعتماد مسموح للمالك فقط');
    await render(me('owner'));await click('فتح التفاصيل');
    const ownerButton=button('مراجعة عكس الاعتماد');expect(ownerButton).toBeDefined();expect(ownerButton!.disabled).toBe(false);
    expect(host.textContent).not.toContain('عكس الاعتماد مسموح للمالك فقط');
    await click('مراجعة عكس الاعتماد');
    expect(button('عكس الاعتماد')).toBeDefined();
    // السبب إلزامي: مفيش أي كتابة قبل اختياره
    expect(writes()).toHaveLength(0);
    await change('سبب العكس','correction');
    await click('عكس الاعتماد');
    expect(writes()).toHaveLength(1);
    const call=writes().at(-1)!;
    expect(new URL(String(call[0]),'https://fictional.test').pathname).toBe('/api/billing/payroll/'+id+'/void');
    expect(body(call)).toEqual({payroll_id:id,expected_version:2,reason_code:'correction'});
    expect(host.textContent).toContain('معكوس');
  });
  it('treats teachers/me 404 as no linked teacher without requesting payroll',async()=>{
    profileMissing=true;await render(me('teacher'),'own');expect(host.textContent).toContain('مفيش ملف مدرس نشط مرتبط بحسابك');expect(host.textContent).toContain('مش متاح حاليًا');expect(transport.mock.calls.map(([url])=>url)).toEqual(['/api/teachers/me']);
  });
  it('treats mine 404 as unavailable, not no linked teacher or an empty list',async()=>{
    listFailure=404;await render(me('teacher'),'own');expect(host.textContent).toContain('مش متاح حاليًا');expect(host.textContent).not.toContain('مفيش ملف مدرس نشط مرتبط بحسابك');expect(host.textContent).not.toContain('مفيش استحقاقات');expect(transport.mock.calls.map(([url])=>url)).toEqual(['/api/teachers/me','/api/billing/payroll/mine?limit=25']);
  });
  it('rejects missing, malformed and non-v4 create keys before transport',async()=>{
    const s=new AbortController().signal;
    for(const bad of ['',undefined,null,'00000000-0000-1000-8000-000000000001','00000000-0000-4000-7000-000000000001'])await expect(createPayrollDraft(me('admin'),{payroll:facts,idempotency_key:bad as string},s)).rejects.toMatchObject({status:400});
    expect(transport).not.toHaveBeenCalled();await expect(createPayrollDraft(me('admin'),{payroll:facts,idempotency_key:key},s)).resolves.toEqual({payroll_id:id,version:1});
  });
  it('rejects raw noninteger or missing amounts/currencies and future period end; accepts Cairo today',async()=>{
    const s=new AbortController().signal,today=cairoToday(new Date()),valid={...facts,period_start:cairoToday(new Date(Date.now()-86400000)),period_end:today};
    for(const bad of [{amount:1.5},{amount:-0},{amount:0},{amount:Number.MAX_SAFE_INTEGER+1},{amount:'100'},{currency:undefined},{currency:'EUR'},{period_end:'9999-12-31'}])await expect(createPayrollDraft(me('admin'),{payroll:{...valid,...bad} as PayrollFacts,idempotency_key:key},s)).rejects.toMatchObject({status:400});
    expect(transport).not.toHaveBeenCalled();await createPayrollDraft(me('admin'),{payroll:valid,idempotency_key:key},s);expect(body(writes()[0]!).payroll).toEqual(valid);
  });
  it('accepts touching inclusive overlap dates in detail and blocks confirm with 409 without POST',async()=>{
    const s=new AbortController().signal;
    for(const b of [{kind:'overlap',period_start:'2025-12-01',period_end:facts.period_start},{kind:'overlap',period_start:facts.period_end,period_end:'2026-02-28'}] as const){
      block=b;const d=await payrollDetail(me('admin'),id,s);expect(d.confirmation_block).toEqual(b);await expect(confirmPayrollDraft(me('admin'),d,s)).rejects.toMatchObject({status:409,code:'conflict'});
    }expect(writes()).toHaveLength(0);
  });
  it('maps known and concurrent closed period to conflict 409 and displays the refreshed block',async()=>{
    const s=new AbortController().signal;await expect(confirmPayrollDraft(me('admin'),{row:draft,confirmation_block:{kind:'closed_period'}},s)).rejects.toMatchObject({status:409,code:'conflict'});expect(writes()).toHaveLength(0);
    rows=[draft];await render();await click('فتح التفاصيل');await click('مراجعة الاعتماد');
    writeOverride=async()=>{block={kind:'closed_period'};return response({error:{code:'conflict',message:'private lock details'}},409);};
    await click('اعتماد الاستحقاق');expect(host.textContent).toContain('الفترة المحاسبية مقفولة');expect(host.textContent).not.toContain('private lock details');expect(button('مراجعة الاعتماد')?.disabled).toBe(true);expect(body(writes()[0]!).deferral_reason).toBeNull();
  });
  it('uses the selected payroll ID in both dynamic path and body for all client actions',async()=>{
    const s=new AbortController().signal,actor=me('admin');await revisePayrollDraft(actor,draft,{...facts,amount:500000},s);
    await confirmPayrollDraft(actor,{row:draft,confirmation_block:null},s);
    await cancelPayrollDraft(actor,draft,'correction',s);
    expect(writes().map(c=>[c[0],body(c).payroll_id])).toEqual([['/api/billing/payroll/'+id,id],['/api/billing/payroll/'+id+'/confirm',id],['/api/billing/payroll/'+id+'/cancel',id]]);
  });
  it('requires strict period end after start for parse, create, revise and confirm',async()=>{
    const s=new AbortController().signal,actor=me('admin'),same={...facts,period_end:facts.period_start},reverse={...facts,period_start:facts.period_end,period_end:facts.period_start};
    for(const f of [same,reverse]){
      expect(parsePayrollInput({...f,amount:'4500.01'},facts.period_end)).toBeNull();
      await expect(createPayrollDraft(actor,{payroll:f,idempotency_key:key},s)).rejects.toMatchObject({status:400});
      await expect(revisePayrollDraft(actor,draft,f,s)).rejects.toMatchObject({status:400});
      await expect(confirmPayrollDraft(actor,{row:{...draft,...f},confirmation_block:null},s)).rejects.toMatchObject({status:400});
    }
    expect(transport).not.toHaveBeenCalled();expect(parsePayrollInput({...facts,amount:'4500.01'},facts.period_end)).toEqual(facts);
    await createPayrollDraft(actor,{payroll:facts,idempotency_key:key},s);await revisePayrollDraft(actor,draft,{...facts,period_end:'2026-01-30'},s);await confirmPayrollDraft(actor,{row:draft,confirmation_block:null},s);expect(writes()).toHaveLength(3);
  });
  it('shows Arabic equal-period validation and permits review only after correcting the end date',async()=>{
    await render();await click('+ إضافة استحقاق');await fill();await change('نهاية الفترة / تاريخ الترحيل',facts.period_start);await click('مراجعة المسودة');
    expect(host.textContent).toContain('تاريخ نهاية الفترة لازم يكون بعد تاريخ البداية');expect(button('حفظ المسودة')).toBeUndefined();expect(writes()).toHaveLength(0);
    await change('نهاية الفترة / تاريخ الترحيل',facts.period_end);await click('مراجعة المسودة');expect(button('حفظ المسودة')).toBeDefined();expect(writes()).toHaveLength(0);
  });
  // ٩ ديسمبر ٢٠٢٦: العقد بقى بيطلّع **كل** الناقص مرة واحدة (بدل «ناقص: المدرس» واحدة واحدة)،
  // وقاعدة ترتيب الفترة بقت رسالة تحت خانة نهاية الفترة من الكتالوج.
  it('shows all missing fields at once, with the period rule under the end date',async()=>{
    await render();await click('+ إضافة استحقاق');
    await change('بداية الفترة',facts.period_start);await change('نهاية الفترة / تاريخ الترحيل',facts.period_start);await click('مراجعة المسودة');
    expect(host.textContent).toContain('تاريخ نهاية الفترة لازم يكون بعد تاريخ البداية، ولا يجوز تساوي التاريخين.');
    await change('نهاية الفترة / تاريخ الترحيل',facts.period_end);await click('مراجعة المسودة');
    for(const text of ['اختار المدرس.','اختار تصنيف المصروف.','اكتب المبلغ.','اختار العملة.'])expect(host.textContent).toContain(text);
    expect(host.querySelector('[data-wahy-form-remaining]')?.textContent).toBe('ناقص ٤ حقول');
    expect(document.activeElement).toBe(host.querySelector('#payroll-teacher'));
    expect(host.textContent).not.toContain('ناقص: المدرس');
    await change('المدرس',teacherId);await change('تصنيف المصروف','salary');await change('المبلغ','4500.01');await change('العملة','EGP');
    await click('مراجعة المسودة');expect(button('حفظ المسودة')).toBeDefined();expect(writes()).toHaveLength(0);
  });
  it('keeps historical same-day draft readable and revisable but prevents confirmation',async()=>{
    current={...draft,period_end:draft.period_start};rows=[current];await render();await click('فتح التفاصيل');
    expect(button('مراجعة الاعتماد')?.disabled).toBe(true);expect(host.textContent).toContain('تاريخ نهاية الفترة لازم يكون بعد تاريخ البداية');expect(button('تعديل المسودة')?.disabled).toBe(false);expect(button('إلغاء المسودة')?.disabled).toBe(false);expect(writes()).toHaveLength(0);
  });
  it('admin records a manual salary payment against a confirmed payroll in minor units; read mode cannot',async()=>{
    current=confirmed;rows=[confirmed];writeOverride=(p)=>p.endsWith('/payments')?Promise.resolve(response({payroll_payment_id:journal})):undefined;
    await render();await click('فتح التفاصيل');
    // ٩ ديسمبر ٢٠٢٦: خانة المبلغ جاية متعبّية بالمتتبقي، وقيمة قابلة للتغيير.
    expect((host.querySelector('.payroll-pay input') as HTMLInputElement).value).toBe(String((confirmed.outstanding??0)/100));
    // قرار أحمد ٩ ديسمبر ٢٠٢٦: الزرار شغّال دايمًا، والضغطة بتقول الناقص برسالة تحت الخانة.
    expect(button('حفظ')?.disabled).toBe(false);
    await change('المبلغ ('+confirmed.currency+')',String(confirmed.amount));
    await act(async()=>{button('حفظ')!.click();});
    // الرسالة بتقول الرقم بنفسه — مفيش «أكبر من المتبقي» من غير مبلغ.
    expect(host.textContent).toContain('المبلغ أكبر من المتبقي على الاستحقاق. المتبقي '+moneyText(confirmed.outstanding,'EGP'));
    expect(writes().filter(c=>String(c[0]).endsWith('/payments'))).toHaveLength(0);
    await change('المبلغ ('+confirmed.currency+')','100٫5');await change('تاريخ الصرف',cairoToday(new Date()));
    await click('حفظ');
    const w=writes().find(c=>String(c[0]).endsWith('/payments'))!;expect(new URL(String(w[0]),'https://x.test').pathname).toBe('/api/billing/payroll/'+id+'/payments');
    expect(body(w)).toEqual({payroll_id:id,currency:'EGP',amount:10050,payment_date:cairoToday(new Date()),idempotency_key:key});
    await change('المبلغ ('+confirmed.currency+')',String(confirmed.amount));expect(button('حفظ')?.disabled).toBe(false);
    await act(async()=>root.unmount());root=createRoot(host);await render(me('admin'),'read');await click('فتح التفاصيل');expect(button('حفظ')).toBeUndefined();
  });

  // 8 ديسمبر 2026: محرر الاستحقاق خطوة جوه الشاشة، فبيدخل الهيستوري؛ والرجوع بيقفله مش بيطلّع الموظف بره.
  const withHistory = async (run: (pushes: string[]) => Promise<void>) => {
    const realPush = window.history.pushState.bind(window.history), pushes: string[] = [];
    const showD = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
    const closeD = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', ''); } });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, writable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open'); } });
    window.history.pushState = ((st: unknown, t: string, u?: string | URL | null) => { pushes.push(String(u)); return realPush(st as never, t, u); }) as typeof window.history.pushState;
    try { await run(pushes); } finally {
      window.history.pushState = realPush;
      if (showD) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showD); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
      if (closeD) Object.defineProperty(HTMLDialogElement.prototype, 'close', closeD); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
    }
  };
  const backKey = async () => { await act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); }); };

  it('محرر الاستحقاق: الرجوع بيقفله ويرجّع للسجل', async () => {
    await withHistory(async (pushes) => {
      await render();
      await click('+ إضافة استحقاق');
      expect(pushes).toHaveLength(1);
      expect(host.querySelector('.payroll-editor')).not.toBeNull();
      await backKey();
      expect(pushes).toHaveLength(1);
      await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector('.payroll-editor')).toBeNull(); });
    });
  });

  it('محرر الاستحقاق: تعديل غير محفوظ ⇒ الرجوع بيسأل والمحرر بيفضل', async () => {
    await withHistory(async () => {
      await render();
      await click('+ إضافة استحقاق');
      await change('المبلغ', '1500');
      await backKey();
      expect(host.querySelector('dialog[open]')).not.toBeNull();
      expect(host.querySelector('.payroll-editor')).not.toBeNull();
    });
  });
  it('تصنيف المصروف في الاستحقاق بقى بحث مش سكرول',async()=>{
    // ٩ ديسمبر ٢٠٢٦: التعميم — كان `<select>`، فالتست بيفشل قبل الإصلاح.
    await render();await click('+ إضافة استحقاق');
    const norm=(t:string|null|undefined)=>(t??'').replaceAll('*','').trim();
    const l=Array.from(host.querySelectorAll('label')).find(e=>norm(e.textContent)===('تصنيف المصروف')) ?? Array.from(host.querySelectorAll('label')).find(e=>norm(e.textContent).startsWith('تصنيف المصروف'));
    const el=(l?.control ?? l?.querySelector<HTMLInputElement>('input')) as HTMLInputElement;
    expect(el.getAttribute('role')).toBe('combobox');
    if(el.getAttribute('aria-expanded')!=='true')await act(async()=>{el.focus();});
    const menuOf=(box:HTMLInputElement)=>{const id=box.getAttribute('aria-controls');const m=id?document.getElementById(id):null;return [...(m?.querySelectorAll<HTMLElement>('[role="option"]')??[])].map(o=>o.textContent??'');};
    expect(menuOf(el)).toEqual(['أجور المدرسين']);
    await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,'مفيش');el.dispatchEvent(new Event('input',{bubbles:true}));});
    expect(menuOf(el)).toEqual([]);
    expect(document.body.textContent).toContain('مفيش تصنيف قريب من الاسم ده.');
  });

});

