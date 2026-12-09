import { act } from 'react';
import { chooseSearchOption } from './helpers/search-select';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { Expenses } from '../../modules/billing/ui/Expenses';
import { PanelHost } from '../shell/ControlPanel';
import { adGrant,expenseGrant,categories,accounts,execute,readExpense,parseSpendMinor,validDay,drafts,expenseDocuments,emptyExpenseFilters,type ExpenseFacts } from '../../modules/billing/ui/expense-client';
import { moneyText } from '../../modules/billing/ui/money';
import { ERROR_CODE_TEXT } from '../../shared/error-text';
import { EXPENSE_RECORD_CONFLICT } from '../../modules/billing/ui/expense-client';
import { canOpenPage } from '../access';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me,Role } from '../api';
import { pickDay } from './date-picker-helpers';

const id='01ARZ3NDEKTSV4RRFFQ69G5FAV',journal='01ARZ3NDEKTSV4RRFFQ69G5FAW',account='01ARZ3NDEKTSV4RRFFQ69G5FAX',entry='01ARZ3NDEKTSV4RRFFQ69G5FAY',key='00000000-0000-4000-8000-000000000001',day='2020-01-01';
const actor=(role:Role):Me=>({user:{id:'fictional-'+role,name:'تجريبي',username:'fake',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const facts:ExpenseFacts={category_code:'demo_operations',currency:'USD',amount:4801,expense_date:day,payee_label:'software_provider',description:'software_subscription',receipt_ref:null};
const catalog={can_manage:true,rows:[{code:facts.category_code,label:'تصنيف تجريبي'}]},adCatalog={can_enter_manual:true,rows:[{id:account,label:'حساب تجريبي',currency:'EGP',sync_start_date:null}]};
const response=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});
const failure=(status:number,code:string)=>response({error:{code,message:'FICTIONAL_PRIVATE_ERROR'}},status);
const signal=()=>new AbortController().signal;
const baseRow={...facts,expense_id:id,version:1,status:'draft',journal_id:null,posting_date:null};
const read=(patch:Record<string,unknown>={},payment:Record<string,unknown>={})=>({expense:{...baseRow,...patch},payment_status:null,paid_amount:null,outstanding:null,...payment});
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return {promise,resolve};}
describe('expense screen, proposed endpoints only',()=>{
 let host:HTMLDivElement,root:Root;
 beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('crypto',{randomUUID:()=>key});host=document.createElement('div');document.body.append(host);root=createRoot(host);});
 afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
 const render=async(me=actor('owner'))=>{await act(async()=>root.render(<Expenses initialView="new" me={me}/>));};
 const button=(label:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===label);
 const click=async(label:string)=>{const b=button(label);expect(b).toBeDefined();expect(b!.disabled).toBe(false);await act(async()=>b!.click());};
 // الحقل ممكن يكون جوه الليبل (input خام) أو بره الليبل موصول بيه بـ`for` (FormField/TextField) — الاتنين بيتلاقوا.
 const field=(label:string)=>{
  // اسم الليبل ممكن يكون متبوع بعلامة «مطلوب» (*) من FormField — الاسم هو اللي بيتقارن، مش النص كله.
  const nameOf=(l:HTMLLabelElement)=>(l.firstChild?.textContent??'').replace(/\s*\*$/,'').trim();
  const l=Array.from(host.querySelectorAll('label')).find(l=>nameOf(l)===label);
  if(!l) return undefined;
  const inside=l.querySelector<HTMLInputElement|HTMLSelectElement>('input,select');
  if(inside) return inside;
  // الحقل اللي في نفس غلاف FormField (الليبل و`for` ملك الكومبوننت، والـid الداخلي ممكن يختلف).
  const w=l.closest('.wahy-form-field')?.querySelector('input,select');
  if(w) return w as HTMLInputElement|HTMLSelectElement;
  const id=l.getAttribute('for');const linked=id?document.getElementById(id):null;
  return (linked as HTMLInputElement|HTMLSelectElement|null)??undefined;
 };
// رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: التاريخ بقى PICKER — بنفتح التقويم ونضغط اليوم زي الموظف.
 const pickDate=async(label:string,iso:string)=>{const t=host.querySelector<HTMLButtonElement>(`button[data-date-field][aria-label="${label}"]`);expect(t,label).toBeTruthy();await pickDay(host,t!,iso);};
 async function value(label:string,v:string){const el=field(label);expect(el).toBeTruthy();if(el instanceof HTMLInputElement&&el.getAttribute('role')==='combobox'){await chooseSearchOption(host,el,v);return;}const select=el instanceof HTMLSelectElement,proto=select?HTMLSelectElement.prototype:HTMLInputElement.prototype;await act(async()=>{Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,v);el!.dispatchEvent(new Event(select?'change':'input',{bubbles:true}));});}
 async function fillExpense(){await value('تصنيف المصروف',facts.category_code);await value('الجهة المستفيدة',facts.payee_label);await value('العملة',facts.currency);await value('المبلغ','48٫01');await pickDate('تاريخ المصروف (القاهرة)',day);await value('وصف المصروف',facts.description);}
 async function prepareExpense(){await fillExpense();await click('مراجعة المصروف');expect(host.querySelector('.expense-review .billing-money')?.textContent).toBe(moneyText(facts.amount,facts.currency));}
 async function fillAd(kind:'base'|'adjustment',amount:string){await value('الحساب الإعلاني',account);await pickDate('اليوم (القاهرة)',day);await value('نوع السجل',kind);await value('المبلغ',amount);if(kind==='adjustment')await value('سبب التسوية','platform_credit');}
 it.each(['owner','admin','marketing','sales','coordinator','teacher'] as const)('restricts navigation and service access for %s',async role=>{
  const me=actor(role),fetch=vi.fn(async()=>response(catalog));vi.stubGlobal('fetch',fetch);
  expect(canOpenPage(me,'expenses')).toBe(role==='owner'||role==='admin');expect(expenseGrant(me)).toBe(role==='owner'||role==='admin');expect(adGrant(me)).toBe(role==='owner');
  if(!expenseGrant(me)){await render(me);await expect(categories(me,signal())).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();}
  if(role!=='owner'){await expect(accounts(me,signal())).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();}
 });
 it('rejects missing payment grant and the marketing grant alone',async()=>{
  const fetch=vi.fn();vi.stubGlobal('fetch',fetch);
  for(const me of [{...actor('owner'),permissions:['payroll.manage']},{...actor('admin'),permissions:['payroll.manage']},{...actor('marketing'),permissions:['adSpend.manage','adSpend.read','billing.recordPayment','payroll.manage']}]){expect(canOpenPage(me,'expenses')).toBe(false);await expect(execute(me,{kind:'create',facts,key},signal())).rejects.toMatchObject({status:403});}
  expect(fetch).not.toHaveBeenCalled();
 });
 it('B8-14: untouched form switches tabs freely; a changed new expense asks, and «حفظ وانتقال» saves a draft only',async()=>{
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>url.endsWith('expense-categories')?response(catalog):url.endsWith('/accounts')?response(adCatalog):init?.method==='POST'?response({expense_id:id,version:1}):response(read()));vi.stubGlobal('fetch',fetch);await render();
  await click('الصرف الإعلاني');expect(host.textContent).not.toContain('في تغييرات لسه ما اتحفظتش');await click('المصروفات العامة');
  await fillExpense();await click('الصرف الإعلاني');expect(host.textContent).toContain('في تغييرات لسه ما اتحفظتش. تحفظها قبل ما تنتقل؟');
  await click('فضل هنا');expect(host.textContent).not.toContain('في تغييرات لسه ما اتحفظتش');expect(field('المبلغ')).toBeTruthy();
  await click('الصرف الإعلاني');await click('حفظ وانتقال');
  const posts=fetch.mock.calls.filter(([,i])=>i?.method==='POST');expect(posts).toHaveLength(1);expect(String(posts[0]![0])).not.toContain('confirm');
  expect(host.textContent).not.toContain('في تغييرات لسه ما اتحفظتش');expect(button('الصرف الإعلاني')?.getAttribute('aria-pressed')).toBe('true');
 });
 it('B8-14: editing a saved draft counts as changed; untouched edit leaves freely',async()=>{
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>url.endsWith('expense-categories')?response(catalog):url.endsWith('/accounts')?response(adCatalog):init?.method==='POST'?response({expense_id:id,version:1}):response(read()));vi.stubGlobal('fetch',fetch);await render();
  await prepareExpense();await click('حفظ المسودة');await click('تعديل المسودة');
  await click('الصرف الإعلاني');expect(host.textContent).not.toContain('في تغييرات لسه ما اتحفظتش');await click('المصروفات العامة');
  await value('المبلغ','99');await click('الصرف الإعلاني');expect(host.textContent).toContain('في تغييرات لسه ما اتحفظتش. تحفظها قبل ما تنتقل؟');
  await click('فضل هنا');expect(field('المبلغ')).toBeTruthy();
 });
 it.each([403,404,'network'] as const)('shows unavailable, not an empty or editable form (%s)',async status=>{
  const fetch=vi.fn(async()=>{if(status==='network')throw Error('FICTIONAL_PRIVATE_ERROR');return failure(status,status===403?'forbidden':'not_found');});vi.stubGlobal('fetch',fetch);await render();expect(host.textContent).toContain('مش متاح حاليًا');expect(host.textContent).not.toContain('مفيش تصنيفات');expect(host.querySelector('form')).toBeNull();expect(host.textContent).not.toContain('FICTIONAL_PRIVATE_ERROR');
 });
 it('distinguishes loading, actual empty, invalid response and explicit denial',async()=>{
  const pending=deferred<Response>(),fetch=vi.fn(async()=>pending.promise);vi.stubGlobal('fetch',fetch);await render();expect(host.textContent).toContain('جارٍ التحميل');expect(host.querySelector('form')).toBeNull();
  await act(async()=>pending.resolve(response({can_manage:true,rows:[]})));expect(host.textContent).toContain('مفيش تصنيفات');expect(host.textContent).not.toContain('مش متاح حاليًا');
  fetch.mockImplementation(async()=>response({can_manage:true,rows:[{code:'bad!',label:'تجريبي'}]}));await act(async()=>root.render(<Expenses initialView="new" me={{...actor('owner'),user:{...actor('owner').user,id:'second-fake'}}}/>));expect(host.querySelector('form')).toBeNull();expect(host.querySelector('[role="alert"]')).not.toBeNull();
  fetch.mockImplementation(async()=>response({can_manage:false,rows:catalog.rows}));await render(actor('admin'));expect(host.textContent).toContain('مش متاح حاليًا');expect(host.querySelector('form')).toBeNull();
 });
 it('02n: preserves legacy draft decoding and rejects malformed saved rows',async()=>{
  const draftRow={expense_id:id,version:1,category_code:'software',currency:'USD',amount:4903,expense_date:'2026-12-01',payee_label:'software_provider',description:'software_subscription'};
  const fetch=vi.fn(async()=>response({truncated:false,rows:[draftRow]}));vi.stubGlobal('fetch',fetch);
  await expect(drafts(actor('owner'),signal())).resolves.toEqual({truncated:false,rows:[draftRow]});
  fetch.mockImplementation(async()=>response({truncated:false,rows:[{...draftRow,amount:-1}]}));await expect(drafts(actor('owner'),signal())).rejects.toMatchObject({status:500});
 });
 it('complete list: opens saved records in the common form, retains all statuses, rejects malformed rows, and gives the accountant create without record actions',async()=>{
  const {receipt_ref,...withoutReceipt}=facts;
  const a={...withoutReceipt,expense_id:id,version:1,category_label:'تصنيف تجريبي',status:'draft',posting_date:null},b={...a,expense_id:journal,version:2,status:'confirmed',posting_date:day},c={...a,expense_id:account,version:2,status:'cancelled'};
  let bad=false;
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>{
   if(url.includes('/expense-documents?')){const q=new URL(url,'https://fixture.invalid').searchParams;const all=[a,b,c];return response({rows:bad?[{...a,amount:-1}]:all,total:bad?1:3,offset:Number(q.get('offset')),limit:Number(q.get('limit')),totals:bad?[]:[{currency:'USD',amount:90000,count:2}]});}
   if(url.endsWith('/expense-categories'))return response(catalog);
   if(url.endsWith('/'+id))return response(read());
   return failure(404,'not_found');
  });vi.stubGlobal('fetch',fetch);
  const open=async(me:Me)=>{await act(async()=>root.render(<PanelHost page="expenses" args={{}} onNavigate={()=>{}} me={me}><Expenses me={me}/></PanelHost>));};
  await open(actor('accountant'));
  await vi.waitFor(()=>expect(host.querySelectorAll('table[aria-label="قائمة المصروفات"] tbody tr')).toHaveLength(3));
  const totals=host.querySelector('[data-expense-totals]');expect(totals).not.toBeNull();expect(totals!.textContent).toContain('900.00 USD');expect(totals!.textContent).toContain('2 صف');expect(totals!.textContent).toContain('على 2 صف من 3');
  expect(host.textContent).toContain('مسودة محفوظة');expect(host.textContent).toContain('مصروف مؤكد');expect(host.textContent).toContain('مسودة ملغاة');
  expect(host.textContent).not.toContain('حسابك للقراءة فقط');expect(button('إضافة مصروف')?.disabled).toBe(false);
  await act(async()=>host.querySelector<HTMLTableRowElement>('table[aria-label="قائمة المصروفات"] tbody tr')!.click());
  await vi.waitFor(()=>expect(host.querySelector('.wahy-form-sheet .expense-record')).not.toBeNull());
  // قرار أحمد 7 ديسمبر 2026 (8:39 م): عنوان السجل هوية (تصنيف + جهة) مش حالة — الحالة في شريط الحالة.
  expect(host.querySelector('.expense-record h3')?.textContent).toContain('مزود برامج');expect(host.querySelector('.wahy-form-state.active')?.textContent).toBe('مسودة');expect(host.textContent).toContain('تقدر تسجّل مصروفات جديدة');expect(button('مصروف جديد')).toBeDefined();expect(button('تعديل المسودة')).toBeUndefined();expect(button('مراجعة ترحيل المصروف')).toBeUndefined();expect(button('مراجعة الإلغاء')).toBeUndefined();expect(button('مراجعة العكس')).toBeUndefined();expect(host.querySelector('form')).toBeNull();
  expect(fetch.mock.calls.every(([u,i])=>i?.method==='GET'&&!u.includes('expense-categories')&&!u.includes('/chatter/'))).toBe(true);
  await vi.waitFor(()=>expect(button('رجوع للقائمة')).toBeDefined());await click('رجوع للقائمة');
  await vi.waitFor(()=>expect(host.querySelectorAll('table[aria-label="قائمة المصروفات"] tbody tr')).toHaveLength(3));
  await click('إضافة مصروف');await vi.waitFor(()=>expect(host.querySelector('form')).not.toBeNull());expect(host.textContent).toContain('مصروف جديد');expect(fetch.mock.calls.some(([u])=>String(u).endsWith('/expense-categories'))).toBe(true);
  await open(actor('owner'));await vi.waitFor(()=>expect(button('إضافة مصروف')).toBeDefined());expect(button('إضافة مصروف')?.disabled).toBe(false);
  await click('إضافة مصروف');await vi.waitFor(()=>expect(host.querySelector('form')).not.toBeNull());
  bad=true;await open({...actor('owner'),user:{...actor('owner').user,id:'bad-fixture-owner'}});
  await vi.waitFor(()=>expect(host.querySelector('.expense-documents [role="alert"]')).not.toBeNull());
  expect(host.querySelector('table[aria-label="قائمة المصروفات"]')).toBeNull();expect(host.querySelector('form')).toBeNull();
 });
 // ٨ ديسمبر ٢٠٢٦: الملخص كان بيجمع الجنيه والدولار في رقم واحد بعلامة «+» — «16,712.50 EGP + 3,334.18 USD» مش إجمالي.
 // كل عملة بقت سطر لوحدها باسمها وكودها، ومفيش علامة جمع ولا رقم مجمّع عبر العملات.
 it('mixed currencies: a labelled total per currency, never one summed figure',async()=>{
  const AL='0123456789ABCDEFGHJKMNPQRSTVWXYZ',mk=(i:number,currency:'EGP'|'USD')=>({expense_id:'01ARZ3NDEKTSV4RRFFQ69G5F'+AL[i>>5]+AL[i&31],version:1,category_code:'software',category_label:'تصنيف تجريبي',currency,amount:1000+i,expense_date:day,payee_label:'software_provider',description:'software_subscription',status:'draft',posting_date:null});
  const rows=Array.from({length:38},(_,i)=>mk(i,i%2?'USD':'EGP'));
  const fetch=vi.fn(async(url:string)=>{
   if(url.includes('/expense-documents?')){const q=new URL(url,'https://fixture.invalid').searchParams;
    return response({rows,total:38,offset:Number(q.get('offset')),limit:Number(q.get('limit')),totals:[{currency:'EGP',amount:1671250,count:14},{currency:'USD',amount:333418,count:24}]});}
   return failure(404,'not_found');
  });
  vi.stubGlobal('fetch',fetch);
  await act(async()=>root.render(<PanelHost page="expenses" args={{}} onNavigate={()=>{}} me={actor('accountant')}><Expenses me={actor('accountant')}/></PanelHost>));
  await vi.waitFor(()=>expect(host.querySelector('[data-expense-totals]')).not.toBeNull());
  const totals=host.querySelector('[data-expense-totals]')!;
  expect(totals.textContent).not.toContain('+');
  const egp=totals.querySelector('[data-expense-total="EGP"]'),usd=totals.querySelector('[data-expense-total="USD"]');
  expect(egp?.textContent).toContain('16,712.50 EGP');expect(egp?.textContent).toContain('الجنيه المصري');expect(egp?.textContent).toContain('14 صف');
  expect(usd?.textContent).toContain('3,334.18 USD');expect(usd?.textContent).toContain('الدولار الأمريكي');expect(usd?.textContent).toContain('24 صف');
  expect(totals.textContent).toContain('على 38 صف من 38');
  // مفيش رقم واحد بيجمع الاثنين: 1,671,250 + 333,418 قرش مينفعش يبقوا مبلغ واحد.
  expect(totals.textContent).not.toContain('20,046');
 });
  // ٨ ديسمبر ٢٠٢٦: السطر كان «14 EGP · 24 USD» — أعداد صفوف بصيغة مبالغ، وجمهور مختلف عن الجدول (٣٨ مقابل ٤٨).
  it('row counts read as rows and the excluded documents are named, so the number and the table agree',async()=>{
   const AL='0123456789ABCDEFGHJKMNPQRSTVWXYZ',mk=(i:number,currency:'EGP'|'USD',status:'draft'|'cancelled'|'voided')=>({expense_id:'01ARZ3NDEKTSV4RRFFQ69G5F'+AL[i>>5]+AL[i&31],version:1,category_code:'software',category_label:'تصنيف تجريبي',currency,amount:1000+i,expense_date:day,payee_label:'software_provider',description:'software_subscription',status,posting_date:status==='voided'?day:null});
   const rows=[...Array.from({length:38},(_,i)=>mk(i,i%2?'USD':'EGP','draft')),...Array.from({length:6},(_,i)=>mk(38+i,'EGP','cancelled')),...Array.from({length:4},(_,i)=>mk(44+i,'USD','voided'))];
   vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.includes('/expense-documents?')?response({rows,total:48,offset:0,limit:80,totals:[{currency:'EGP',amount:1671250,count:14},{currency:'USD',amount:333418,count:24}]}):failure(404,'not_found')));
   await act(async()=>root.render(<PanelHost page="expenses" args={{}} onNavigate={()=>{}} me={actor('accountant')}><Expenses me={actor('accountant')}/></PanelHost>));
   await vi.waitFor(()=>expect(host.querySelector('[data-expense-totals]')).not.toBeNull());
   const totals=host.querySelector('[data-expense-totals]')!;
   expect(totals.querySelector('[data-expense-totals-rows]')?.textContent).toBe('على 38 صف من 48 · 10 مستندات مش داخلين في الإجمالي (مسودة ملغاة أو مصروف معكوس)');
   expect(totals.querySelector('[data-expense-total="EGP"]')?.textContent).toContain('14 صف');
   expect(totals.querySelector('[data-expense-total="USD"]')?.textContent).toContain('24 صف');
   expect(totals.textContent).not.toContain('+');
  });
 it('strict document decoder refuses inconsistent count, duplicate IDs, mismatched filters and private extra fields',async()=>{
  const {receipt_ref,...rest}=facts;const row={...rest,expense_id:id,version:1,status:'draft',category_label:'تصنيف تجريبي',posting_date:null};
  const me=actor('accountant');
  const ok1=[{currency:'USD',amount:100,count:1}];
  for(const body of [{rows:[row],total:2,offset:0,limit:80,totals:ok1},{rows:[row,row],total:2,offset:0,limit:80,totals:ok1},{rows:[{...row,receipt_ref:'private'}],total:1,offset:0,limit:80,totals:ok1},{rows:[{...row,currency:'EGP'}],total:1,offset:0,limit:80,totals:ok1},
   {rows:[row],total:1,offset:0,limit:80},{rows:[row],total:1,offset:0,limit:80,totals:[{currency:'EUR',amount:100,count:1}]},{rows:[row],total:1,offset:0,limit:80,totals:[{currency:'USD',amount:0,count:1}]},{rows:[row],total:1,offset:0,limit:80,totals:[{currency:'USD',amount:100,count:0}]},{rows:[row],total:1,offset:0,limit:80,totals:[{currency:'USD',amount:100,count:1,extra:1}]},
   {rows:[row],total:1,offset:0,limit:80,totals:[{currency:'USD',amount:100,count:1},{currency:'USD',amount:200,count:1}]},{rows:[row],total:1,offset:0,limit:80,totals:[{currency:'USD',amount:100,count:1},{currency:'EGP',amount:100,count:1},{currency:'USD',amount:100,count:1}]}]){
   vi.stubGlobal('fetch',vi.fn(async()=>response(body)));await expect(expenseDocuments(me,{...emptyExpenseFilters,currency:'USD'},0,80,signal())).rejects.toMatchObject({status:500});
  }
 });
 it('a confirmed unpaid expense can be reversed only after choosing a reason; accountant never sends a mutation',async()=>{
  const me=actor('owner'),row={...baseRow,status:'confirmed',version:2,journal_id:journal,posting_date:day} as const;
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>response({expense_id:id,version:3,journal_id:entry}));vi.stubGlobal('fetch',fetch);
  const confirmed={...row,payment_status:'unpaid' as const,paid_amount:0,outstanding:facts.amount};
  await expect(execute(actor('accountant'),{kind:'void',row:confirmed,reason:'correction'},signal())).rejects.toMatchObject({status:403});
  for(const paid_amount of [null,1])await expect(execute(me,{kind:'void',row:{...confirmed,paid_amount},reason:'correction'},signal())).rejects.toMatchObject({status:400});
  await expect(execute(me,{kind:'void',row:confirmed,reason:''},signal())).rejects.toMatchObject({status:400});expect(fetch).not.toHaveBeenCalled();
  await expect(execute(me,{kind:'void',row:confirmed,reason:'correction'},signal())).resolves.toMatchObject({ack:{expense_id:id,version:3},terminal:true});
  expect(fetch.mock.calls[0]?.[0]).toBe('/api/billing/expenses/'+id+'/void');expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({expense_id:id,expected_version:2,reason_code:'correction'});
 });
 it('keeps the amount field focused across ordinary edits and uses the edited amount in preview',async()=>{
  const fetch=vi.fn(async(url:string)=>url.endsWith('expense-categories')?response(catalog):response(read()));vi.stubGlobal('fetch',fetch);await render();await fillExpense();
  const el=field('المبلغ') as HTMLInputElement;expect(el).toBeTruthy();await act(async()=>el.focus());expect(document.activeElement).toBe(el);
  for(const v of ['49','49.03']){await value('المبلغ',v);expect(el.value).toBe(v);expect(document.activeElement).toBe(el);expect(field('المبلغ')).toBe(el);}
  await click('مراجعة المصروف');expect(host.querySelector('.expense-review .billing-money')?.textContent).toBe(moneyText(4903,'USD'));expect(fetch.mock.calls.filter((c)=>c[0].endsWith('/expenses')&&((c as unknown[])[1] as RequestInit|undefined)?.method!=='GET')).toHaveLength(0);
 });
 it('focuses review, return, saved record and ad entry without positive tabindex',async()=>{
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>url.endsWith('expense-categories')?response(catalog):url.endsWith('/accounts')?response(adCatalog):init?.method==='POST'?response({expense_id:id,version:1}):response(read()));vi.stubGlobal('fetch',fetch);await render();
  expect(host.querySelector('.expense-screen')?.getAttribute('dir')).toBe('rtl');const dateValue=host.querySelector('button[data-date-field][aria-label="تاريخ المصروف (القاهرة)"] .date-field-value');expect(dateValue!.getAttribute('dir')).toBe('ltr');expect(host.querySelector('button[data-date-field][aria-label="تاريخ المصروف (القاهرة)"]')!.getAttribute('aria-required')).toBe('true');expect(field('المبلغ')?.labels?.[0]?.textContent?.trim()).toMatch(/^المبلغ/);
  await prepareExpense();expect(document.activeElement).toBe(host.querySelector('.expense-review h3'));await click('رجوع');expect(document.activeElement?.textContent).toBe('مصروف جديد');await click('مراجعة المصروف');await click('حفظ المسودة');
  // قرار أحمد 7 ديسمبر 2026 (8:39 م): عنوان السجل هوية مش حالة — الحالة في شريط الحالة.
  expect(document.activeElement).toBe(host.querySelector('.expense-record h3'));expect(host.querySelector('.wahy-form-state.active')?.textContent).toBe('مسودة');expect(host.querySelector('.expense-record [role=alert]')).toBeNull();
  await click('الصرف الإعلاني');expect(document.activeElement?.textContent).toBe('إدخال الصرف الإعلاني اليدوي');expect(host.querySelector('button[data-date-field][aria-label="اليوم (القاهرة)"] .date-field-value')!.getAttribute('dir')).toBe('ltr');expect(Array.from(host.querySelectorAll<HTMLElement>('[tabindex]')).every(el=>el.tabIndex<=0)).toBe(true);expect(fetch.mock.calls.filter(([,i])=>i?.method==='POST')).toHaveLength(1);
 });
 it('requests the selected inclusive period directly from Meta and shows missing days separately', async () => {
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith('/accounts')) return response(adCatalog);
    if (url.endsWith('/sync')) return response({connection_status: 'connected', pull_status: 'ready', days: []});
    if (url.includes('/period?')) return response({
      from: day, to: '2020-01-02', requested_to: '2020-01-03', account_today: '2020-01-02',
      total_minor: 1244, days: [{date: day, spend: 1244}, {date: '2020-01-02', spend: null}],
    });
    return response(catalog);
  });
  vi.stubGlobal('fetch', fetch);
  await render();
  await click('الصرف الإعلاني');
  await pickDate('من تاريخ', day);
  await pickDate('إلى تاريخ', '2020-01-03');
  await click('عرض تقرير Meta');
  expect(fetch).toHaveBeenCalledWith('/api/meta/spend/period?from=2020-01-01&to=2020-01-03',
    expect.objectContaining({method: 'GET'}));
  const report = host.querySelector('[aria-label="تقرير صرف Meta"]')!;
  expect(report.textContent).toContain(moneyText(1244,'USD'));
  expect(report.textContent).toContain('مش متاح');
  expect(report.textContent).toContain('تقديري');
  expect(report.textContent).toContain('فالتقرير لحد اليوم ده');
 });
 it('registers an EGP account and separately previews current Meta spend', async () => {
  let saved = false;
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
   if (url.endsWith('/accounts') && init?.method === 'POST') {
    expect(JSON.parse(String(init.body))).toEqual({account_id: '123456789'});
    saved = true;
    return response({account_id: account}, 201);
   }
   if (url.endsWith('/accounts')) return response(saved ? adCatalog : {...adCatalog, rows: []});
   if (url.endsWith('/sync')) return response({connection_status: 'connected', pull_status: 'ready', days: []});
   if (url.endsWith('/snapshot')) return response({date: day, requested_at: day + 'T12:00:00Z', spend: 1234});
   return response(catalog);
  });
  vi.stubGlobal('fetch', fetch);
  await render();
  await click('الصرف الإعلاني');
  await click('اسحب الآن');
  expect(host.textContent).toContain(moneyText(1234, 'USD'));
  await click('إضافة حساب إعلاني');
  await value('معرّف حساب Meta المصري', '123456789');
  await click('حفظ الحساب');
  // الحقل بقى بحث مشترك: بيعرض اسم الحساب المختار مش معرّفه. اختبارات الإرسال اللي بتختار الحساب بالمعرّف بتأكد إن المعرّف هو اللي بيتبعت.
  expect(field('الحساب الإعلاني')?.value).toBe('حساب تجريبي · EGP');
  expect((field('العملة') as HTMLInputElement).value).toBe('EGP');
 });
 it('reviews exact amount, saves only a draft, prevents duplicate click, then separately confirms without payment',async()=>{
  const pending=deferred<Response>();let state:Record<string,unknown>=baseRow;
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>{
   if(url.endsWith('expense-categories'))return response(catalog);
   if(url.endsWith('/expenses')&&init?.method==='POST')return pending.promise;
   if(url.endsWith('/confirm')){state={...state,version:2,status:'confirmed',journal_id:journal,posting_date:day};return response({expense_id:id,version:2,journal_id:journal});}
   return response({expense:state,payment_status:null,paid_amount:null,outstanding:null});
  });vi.stubGlobal('fetch',fetch);await render();await prepareExpense();expect(fetch.mock.calls.filter(([,i])=>i?.method==='POST')).toHaveLength(0);expect(host.querySelector('form')).toBeNull();
  const save=button('حفظ المسودة')!;await act(async()=>{save.click();save.click();});expect(fetch.mock.calls.filter(([,i])=>i?.method==='POST')).toHaveLength(1);expect(JSON.parse(String(fetch.mock.calls.find(([,i])=>i?.method==='POST')?.[1]?.body))).toEqual({expense:facts,idempotency_key:key});
  await act(async()=>pending.resolve(response({expense_id:id,version:1})));expect(host.querySelector('.wahy-form-state.active')?.textContent).toBe('مسودة');expect(host.querySelector('.expense-record')?.textContent).not.toContain(id);expect(host.querySelector('.expense-record dl')?.textContent).not.toContain(id);expect(host.textContent).not.toContain('مدفوع');
  await click('مراجعة ترحيل المصروف');expect(host.querySelector('.expense-review .billing-money')?.textContent).toBe(moneyText(4801,'USD'));expect(fetch.mock.calls.filter(([,i])=>i?.method==='POST')).toHaveLength(1);
  await click('تأكيد الترحيل');expect(host.querySelector('.wahy-form-state.active')?.textContent).toBe('مؤكد');expect(button('تعديل المسودة')).toBeUndefined();expect(button('مراجعة الإلغاء')).toBeUndefined();expect(host.textContent).not.toContain('مدفوع');expect(host.querySelector('.expense-record dl')?.textContent).not.toContain(journal);
  const confirm=fetch.mock.calls.find(([u])=>u.endsWith('/confirm'));expect(JSON.parse(String(confirm?.[1]?.body))).toEqual({expense_id:id,expected_version:1,deferral_reason:null});expect(fetch.mock.calls.some(([u])=>u.includes('/payments'))).toBe(false);
 });
 it('uses expected versions for revision and cancellation with independent review steps',async()=>{
  let state:Record<string,unknown>=baseRow;
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>{if(url.endsWith('expense-categories'))return response(catalog);if(url.endsWith('/expenses'))return response({expense_id:id,version:1});if(init?.method==='PATCH'){const b=JSON.parse(String(init.body));state={...state,...b.expense,version:2};return response({expense_id:id,version:2});}if(url.endsWith('/cancel')){state={...state,status:'cancelled',version:3};return response({expense_id:id,version:3});}return response({expense:state});});vi.stubGlobal('fetch',fetch);
  await render();await prepareExpense();await click('حفظ المسودة');await click('تعديل المسودة');await value('المبلغ','49.02');await click('مراجعة المصروف');expect(host.querySelector('.expense-review .billing-money')?.textContent).toBe(moneyText(4902,'USD'));await click('حفظ المسودة');
  const patch=fetch.mock.calls.find(([,i])=>i?.method==='PATCH');expect(JSON.parse(String(patch?.[1]?.body))).toEqual({expense_id:id,expected_version:1,expense:{...facts,amount:4902}});
  await value('سبب إلغاء المسودة','duplicate');await click('مراجعة الإلغاء');await click('تأكيد الإلغاء');expect(host.querySelector('.wahy-form-state.active')?.textContent).toBe('ملغى');expect(button('تعديل المسودة')).toBeUndefined();expect(JSON.parse(String(fetch.mock.calls.find(([u])=>u.endsWith('/cancel'))?.[1]?.body))).toEqual({expense_id:id,expected_version:2,reason_code:'duplicate'});
 });
 it('keeps the exact reviewed UUID and payload on an uncertain network retry',async()=>{
  let attempts=0;const fetch=vi.fn(async(url:string,init?:RequestInit)=>{if(url.endsWith('expense-categories'))return response(catalog);if(init?.method==='POST'){if(++attempts===1)throw Error('offline');return response({expense_id:id,version:1});}return response(read());});vi.stubGlobal('fetch',fetch);
  await render();await prepareExpense();await click('حفظ المسودة');expect(host.textContent).toContain('مش متاح حاليًا');expect(button('رجوع')?.disabled).toBe(true);expect(button('إعادة نفس الطلب')?.disabled).toBe(true);
  await act(async()=>host.querySelector<HTMLInputElement>('.expense-review input[type=checkbox]')!.click());await click('إعادة نفس الطلب');
  const posts=fetch.mock.calls.filter(([,i])=>i?.method==='POST');expect(posts).toHaveLength(2);expect(posts[0]?.[1]?.body).toBe(posts[1]?.[1]?.body);expect(host.querySelector('.wahy-form-state.active')?.textContent).toBe('مسودة');
 });
 it.each([400,409] as const)('does not report success for input or period/version conflict (%s)',async status=>{
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>url.endsWith('expense-categories')?response(catalog):init?.method==='POST'?failure(status,status===400?'validation':'conflict'):response(read()));vi.stubGlobal('fetch',fetch);await render();await prepareExpense();await click('حفظ المسودة');/* 409 في المصروفات بياخد نص EXPENSE_RECORD_CONFLICT (مكتوب بإيد في expense-client.ts:43) مش نص السجل —
      فالتست بيتحقق من الثابت نفسه بدل ما يطابق جملة بالحظ. */
  expect(host.textContent).toContain(status===400?ERROR_CODE_TEXT.validation:EXPENSE_RECORD_CONFLICT);expect(host.textContent).not.toContain('مصروف مؤكد');expect(host.textContent).not.toContain('FICTIONAL_PRIVATE_ERROR');
 });
 it('renders exact neutral Arabic for unknown 409 without leaking raw server detail',async()=>{
  const raw='FICTIONAL_PRIVATE_UNKNOWN_409',fetch=vi.fn(async(url:string,init?:RequestInit)=>url.endsWith('expense-categories')?response(catalog):init?.method==='POST'?response({error:{code:'conflict',message:raw}},409):response(read()));vi.stubGlobal('fetch',fetch);await render();await prepareExpense();await click('حفظ المسودة');expect(host.textContent).toContain('تعذر إكمال العملية بسبب تعارض في السجل. حمّل البيانات تاني وحاول.');expect(host.textContent).not.toContain(raw);expect(host.textContent).not.toContain('مصروف مؤكد');expect(fetch.mock.calls.filter(([,i])=>i?.method==='POST')).toHaveLength(1);
 });
 it('requires server capability for ad entry and never grants it to admin',async()=>{
  const fetch=vi.fn(async(url:string)=>response(url.endsWith('expense-categories')?catalog:{...adCatalog,can_enter_manual:false}));vi.stubGlobal('fetch',fetch);await render();await click('الصرف الإعلاني');expect(host.querySelector('form')).toBeNull();expect(host.textContent).toContain('مش متاح حاليًا');await render(actor('admin'));await click('الصرف الإعلاني');expect(host.querySelector('form')).toBeNull();expect(fetch.mock.calls.filter(([u])=>u.endsWith('/accounts'))).toHaveLength(1);
 });
 it('records only the reviewed signed account-day adjustment in its account currency',async()=>{
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>url.endsWith('expense-categories')?response(catalog):url.endsWith('/accounts')?response(adCatalog):response({entry_id:entry}));vi.stubGlobal('fetch',fetch);await render();await click('الصرف الإعلاني');await fillAd('adjustment','-12٫05');await click('مراجعة الصرف');
  expect(host.querySelector('.expense-review .billing-money')?.textContent).toBe(moneyText(-1205,'EGP'));expect(fetch.mock.calls.filter(([,i])=>i?.method==='POST')).toHaveLength(0);await click('تأكيد تسجيل الصرف');
  expect(JSON.parse(String(fetch.mock.calls.find(([u])=>u.endsWith('/manual'))?.[1]?.body))).toEqual({account_id:account,day,campaign_key:'account',currency:'EGP',amount:-1205,kind:'adjustment',reason_code:'platform_credit',idempotency_key:key});expect(host.textContent).toContain('اتسجل سجل الصرف الإعلاني');expect(host.textContent).toContain('مش تأكيد للترحيل أو السداد');expect(host.querySelector('.expense-record')?.textContent).not.toContain(id);
 });
 it('records a deliberate zero base only after an explicit confirmation, never by accident',async()=>{
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>url.endsWith('expense-categories')?response(catalog):url.endsWith('/accounts')?response(adCatalog):response({entry_id:entry}));vi.stubGlobal('fetch',fetch);await render();await click('الصرف الإعلاني');await fillAd('base','0');await click('مراجعة الصرف');
  const review=host.querySelector('.expense-review')!;expect(review.textContent).toContain('هتسجّل صفر للنهاردة');expect(review.textContent).toContain('بيظهر «ناقص»');
  expect(button('تأكيد تسجيل الصرف')?.disabled).toBe(true);expect(fetch.mock.calls.filter(([,i])=>i?.method==='POST')).toHaveLength(0);
  await act(async()=>host.querySelector<HTMLInputElement>('.expense-review input[type=checkbox]')!.click());
  expect(button('تأكيد تسجيل الصرف')?.disabled).toBe(false);await click('تأكيد تسجيل الصرف');
  expect(JSON.parse(String(fetch.mock.calls.find(([u])=>u.endsWith('/manual'))?.[1]?.body))).toMatchObject({amount:0,kind:'base',reason_code:null});
 });
 it('rejects future days, out-of-allowlist labels and invalid adjustment amounts before fetch',async()=>{
  const fetch=vi.fn();vi.stubGlobal('fetch',fetch);const me=actor('owner');
  expect(validDay('2026-11-28',new Date('2026-11-27T20:00:00.000Z'))).toBe(false);expect(validDay('2026-11-28',new Date('2026-11-27T22:00:00.000Z'))).toBe(true);
  expect(parseSpendMinor('0.00','base')).toBe(0);expect(parseSpendMinor('-0.00','adjustment')).toBeNull();expect(parseSpendMinor('0','adjustment')).toBeNull();expect(parseSpendMinor('-1','base')).toBeNull();expect(parseSpendMinor('0.001','base')).toBeNull();expect(parseSpendMinor('90071992547409.92','base')).toBeNull();
  for(const patch of [{expense_date:'9999-12-31'},{description:'free text'},{payee_label:'unknown'},{amount:-0},{receipt_ref:'arbitrary'}])await expect(execute(me,{kind:'create',key,facts:{...facts,...patch} as ExpenseFacts},signal())).rejects.toMatchObject({status:400});
  const spend={account_id:account,day,campaign_key:'account',currency:'EGP',amount:1,kind:'adjustment',reason_code:null,idempotency_key:key} as const;
  await expect(execute(me,{kind:'ad',spend},signal())).rejects.toMatchObject({status:400});expect(fetch).not.toHaveBeenCalled();
 });
 it('never infers paid or zero from missing read fields and rejects contradictory paid claims',async()=>{
  const me=actor('owner'),confirmed={status:'confirmed',journal_id:journal,posting_date:day,version:2},fetch=vi.fn(async()=>response(read(confirmed)));vi.stubGlobal('fetch',fetch);
  expect(await readExpense(me,id,2,signal())).toMatchObject({payment_status:null,paid_amount:null,outstanding:null});fetch.mockImplementation(async()=>response(read(confirmed,{payment_status:'paid',paid_amount:4800,outstanding:0})));await expect(readExpense(me,id,2,signal())).rejects.toMatchObject({status:500});
  fetch.mockImplementation(async()=>response(read(confirmed,{payment_status:'paid',paid_amount:4801,outstanding:0})));expect((await readExpense(me,id,2,signal())).payment_status).toBe('paid');
 });
 it('سبب «اقفل مراجعة العملية» بيتكتب مرة واحدة على الشاشة (7 ديسمبر)',async()=>{
  const fetch=vi.fn(async(url:string,init?:RequestInit)=>url.endsWith('expense-categories')?response(catalog):url.endsWith('/accounts')?response(adCatalog):init?.method==='POST'?response({expense_id:id,version:1}):response(read()));vi.stubGlobal('fetch',fetch);
  await render();await prepareExpense();
  const text=host.textContent??'';
  expect(text.split('اقفل مراجعة العملية').length-1).toBe(1);
  const ids=[...host.querySelectorAll('[id]')].map(e=>e.id);
  expect(ids.filter((x,i)=>ids.indexOf(x)!==i)).toEqual([]);
 });

});

// QA 5 ديسمبر (بند 82): «مراجعة المصروف» كانت بتطلع رسالة واحدة لأربع احتمالات. كل حقل بقى له رسالته وعلامته.
describe('expense review names the wrong field', () => {
  let host: HTMLDivElement, root: Root;
  // رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: التاريخ بقى PICKER — بنفتح التقويم ونضغط اليوم زي الموظف.
  const pickDate = async (label: string, iso: string) => { const t = host.querySelector<HTMLButtonElement>(`button[data-date-field][aria-label="${label}"]`); expect(t, label).toBeTruthy(); await pickDay(host, t!, iso); };
  beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('crypto', { randomUUID: () => key }); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
  afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  const button = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === label)!;
  // نفس بحث الهيلبر الأول: الاسم من غير علامة «مطلوب»، والحقل ممكن يكون جوه الليبل أو في غلاف FormField.
  const field = (label: string) => {
    const nameOf = (l: HTMLLabelElement) => (l.firstChild?.textContent ?? '').replace(/\s*\*$/, '').trim();
    const l = Array.from(host.querySelectorAll('label')).find(l => nameOf(l) === label);
    if (!l) return undefined;
    const inside = l.querySelector<HTMLInputElement | HTMLSelectElement>('input,select');
    if (inside) return inside;
    const wrapped = l.closest('.wahy-form-field')?.querySelector('input,select');
    if (wrapped) return wrapped as HTMLInputElement | HTMLSelectElement;
    const id = l.getAttribute('for');
    const linked = id ? document.getElementById(id) : null;
    return (linked as HTMLInputElement | HTMLSelectElement | null) ?? undefined;
  };
  const value = async (label: string, v: string) => { const el = field(label)!; if (el instanceof HTMLInputElement && el.getAttribute('role') === 'combobox') { await chooseSearchOption(host, el, v); return; } const sel = el instanceof HTMLSelectElement, proto = sel ? HTMLSelectElement.prototype : HTMLInputElement.prototype; await act(async () => { Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v); el.dispatchEvent(new Event(sel ? 'change' : 'input', { bubbles: true })); }); };
  it('an empty form names the category and marks it, and a zero amount names the amount', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(catalog)));
    await act(async () => root.render(<Expenses initialView="new" me={actor('owner')} />));
    await act(async () => button('مراجعة المصروف').click());
    // عقد الفورم (٩ ديسمبر ٢٠٢٦): كل خانة ناقصة بتتعلّم وتقول رسالتها، مش أول خانة بس.
    expect(host.querySelector('[role=alert]')?.textContent).toContain('اختار تصنيف المصروف');
    expect(field('تصنيف المصروف')!.getAttribute('aria-invalid')).toBe('true');
    expect(field('المبلغ')!.getAttribute('aria-invalid')).toBe('true');
    await value('تصنيف المصروف', facts.category_code); await value('الجهة المستفيدة', facts.payee_label); await value('العملة', 'USD'); await pickDate('تاريخ المصروف (القاهرة)', day); await value('وصف المصروف', facts.description); await value('المبلغ', '0');
    await act(async () => button('مراجعة المصروف').click());
    // قرار 7 ديسمبر 2026: رسالة خانة المبلغ بقت من moneyInputError المشتركة (زي فورم الدفع) بدل رسالة محلية عامة.
    // النص القديم «لازم يكون رقم أكبر من صفر» كان بيقول السبب الغلط لـ«1.234»؛ التأكيد على المعنى مش على صياغة قديمة.
    // الرسالة من مفتاح `moneyAmount` في العقد: بتقول الخانة والخطوة، مش نص محلي في الشاشة.
    expect(host.querySelector('[role=alert]')?.textContent).toContain('المبلغ');
    expect(field('المبلغ')!.getAttribute('aria-invalid')).toBe('true');
    expect(field('تصنيف المصروف')!.getAttribute('aria-invalid')).toBeNull();
  });


});

// ٩ ديسمبر ٢٠٢٦ (أحمد: «كمبوننت عام ونعممه على كله»): تصنيف المصروف بقى بحث مش سكرول.
// قبل الإصلاح الحقل كان `<select>` — مفيش `combobox` ولا قايمة، فالتست بيفشل.
describe('expense category picker is a search field', () => {
  it('typing filters the categories and zero matches shows text, not an empty list', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    try {
      const catalogTwo = { can_manage: true, rows: [{ code: 'demo_operations', label: 'تصنيف تجريبي' }, { code: 'salary', label: 'أجور المدرسين' }] };
      vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('expense-categories') ? response(catalogTwo) : response(read())));
      await act(async () => root.render(<Expenses initialView="new" me={actor('owner')} />));
      const label = Array.from(host.querySelectorAll('label')).find((l) => (l.textContent ?? '').trim().startsWith('تصنيف المصروف'));
      const box = (label?.control ?? label?.querySelector<HTMLInputElement>('input')) as HTMLInputElement;
      expect(box, 'حقل التصنيف').toBeTruthy();
      expect(box.getAttribute('role')).toBe('combobox');
      const shown = () => { const id = box.getAttribute('aria-controls'); const m = id ? document.getElementById(id) : null; return [...(m?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])].map((o) => o.textContent ?? ''); };
      if (box.getAttribute('aria-expanded') !== 'true') await act(async () => { box.focus(); });
      expect(shown()).toEqual(['تصنيف تجريبي', 'أجور المدرسين']);
      await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'أجور'); box.dispatchEvent(new Event('input', { bubbles: true })); });
      expect(shown()).toEqual(['أجور المدرسين']);
      await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, 'مفيش'); box.dispatchEvent(new Event('input', { bubbles: true })); });
      expect(shown()).toEqual([]);
      expect(document.body.textContent).toContain('مفيش تصنيف قريب من الاسم ده.');
    } finally {
      await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
    }
  });
});
