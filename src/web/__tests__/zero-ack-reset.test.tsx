// ٨ ديسمبر ٢٠٢٦ — تأكيد «المنصة صرفت صفر» بيتصفّر لما **الهدف** يتغيّر (المبلغ / اليوم / نوع السجل)،
// مش عند كل render. الباتش ده استثناء مقصود عن `8501c1f8`: النسخة الأصلية ما كانتش بتصفّر خالص،
// فالموظف كان بيأكّد صفر مرة، وبعدين يغيّر المبلغ ويجد الموافقة لسه معاه.
import { act } from 'react';
import { chooseSearchOption } from './helpers/search-select';
import { createRoot,type Root } from 'react-dom/client';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
import { Expenses } from '../../modules/billing/ui/Expenses';
import { ROLE_GRANTS } from '../../contracts/permissions';
import type { Me,Role } from '../api';
import { pickDay } from './date-picker-helpers';


const entry='01ARZ3NDEKTSV4RRFFQ69G5FAV',acc1='01ARZ3NDEKTSV4RRFFQ69G5FAX',acc2='01ARZ3NDEKTSV4RRFFQ69G5FAZ',key='00000000-0000-4000-8000-000000000001',day='2020-01-01';
const ACK='متأكد إن المنصة صرفت صفر النهاردة';
const actor=(role:Role):Me=>({user:{id:'fictional-'+role,name:'تجريبي',username:'fake',role,totp_enabled:true,mfa_required:true},permissions:Object.keys(ROLE_GRANTS[role])});
const catalog={can_manage:true,rows:[{code:'demo_operations',label:'تصنيف تجريبي'}]};
const adCatalog={can_enter_manual:true,rows:[{id:acc1,label:'حساب أول',currency:'EGP',sync_start_date:null},{id:acc2,label:'حساب تاني',currency:'EGP',sync_start_date:null}]};
const response=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json'}});

describe('تأكيد الصفر: بيتصفّر مع تغيّر الهدف بس',()=>{
 let host:HTMLDivElement,root:Root;
 beforeEach(()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('crypto',{randomUUID:()=>key});
  vi.stubGlobal('fetch',vi.fn(async(url:string,init?:RequestInit)=>url.endsWith('expense-categories')?response(catalog):url.endsWith('/accounts')?response(adCatalog):init?.method==='POST'?response({entry_id:entry}):response({rows:[],next_cursor:null})));
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
 });
 afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
 const render=async()=>{await act(async()=>root.render(<Expenses initialView="new" me={actor('owner')}/>));};
 const button=(label:string)=>Array.from(host.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent===label);
 const click=async(label:string)=>{const b=button(label);expect(b,label).toBeDefined();expect(b!.disabled,label).toBe(false);await act(async()=>b!.click());};
// رسالة أحمد ٨ ديسمبر ٢٠٢٦ ٢:٣٥ م: التاريخ بقى PICKER — بنفتح التقويم ونضغط اليوم زي الموظف.
 const pickDate=async(label:string,iso:string)=>{const t=host.querySelector<HTMLButtonElement>(`button[data-date-field][aria-label="${label}"]`);expect(t,label).toBeTruthy();await pickDay(host,t!,iso);};
 const field=(label:string)=>{
  const nameOf=(l:HTMLLabelElement)=>(l.firstChild?.textContent??'').replace(/\s*\*$/,'').trim();
  const l=Array.from(host.querySelectorAll('label')).find(l=>nameOf(l)===label);
  if(!l)return undefined;
  const inside=l.querySelector<HTMLInputElement|HTMLSelectElement>('input,select');
  if(inside)return inside;
  const w=l.closest('.wahy-form-field')?.querySelector('input,select');
  if(w)return w as HTMLInputElement|HTMLSelectElement;
  const id=l.getAttribute('for');const linked=id?document.getElementById(id):null;
  return (linked as HTMLInputElement|HTMLSelectElement|null)??undefined;
 };
 const value=async(label:string,v:string)=>{const el=field(label);expect(el,label).toBeTruthy();if(el instanceof HTMLInputElement&&el.getAttribute('role')==='combobox'){await chooseSearchOption(host,el,v);return;}const select=el instanceof HTMLSelectElement,proto=select?HTMLSelectElement.prototype:HTMLInputElement.prototype;await act(async()=>{Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,v);el!.dispatchEvent(new Event(select?'change':'input',{bubbles:true}));});};
 const ackBox=():HTMLInputElement=>{
  const byAria=host.querySelector<HTMLInputElement>(`input[aria-label="${ACK}"]`);
  if(byAria)return byAria;
  const l=Array.from(host.querySelectorAll('label')).find(l=>l.textContent?.trim()===ACK);
  const id=l?.getAttribute('for');const el=id?document.getElementById(id):l?.querySelector('input');
  expect(el,'مربع تأكيد الصفر').toBeTruthy();
  return el as HTMLInputElement;
 };
 const ack=async()=>{const box=ackBox();await act(async()=>{box.click();});};
 const confirmButton=()=>{const b=button('تأكيد تسجيل الصرف');expect(b,'زرار تأكيد تسجيل الصرف').toBeDefined();return b!;};
 const fillAd=async(account:string,amount:string)=>{await value('الحساب الإعلاني',account);await pickDate('اليوم (القاهرة)',day);await value('نوع السجل','base');await value('المبلغ',amount);};

 it('أكّد صفر على مبلغ A، غيّر المبلغ لـB، الموافقة لازم ترجع فاضية',async()=>{
  await render();
  await click('الصرف الإعلاني');
  await fillAd(acc1,'0');
  await click('مراجعة الصرف');
  expect(host.querySelector('[data-zero-spend]'),'تنبيه الصفر ظاهر').not.toBeNull();
  expect(confirmButton().disabled,'مقفول قبل التأكيد').toBe(true);
  await ack();
  expect(confirmButton().disabled,'مفتوح بعد التأكيد').toBe(false);
  // مبلغ تاني: الهدف اتغيّر
  await click('رجوع');
  await value('المبلغ','50');
  await click('مراجعة الصرف');
  expect(host.querySelector('[data-zero-spend]'),'مفيش صفر في المبلغ التاني').toBeNull();
  // رجع لنفس المبلغ الأول: الموافقة القديمة مايصحّش ترجع معاه
  await click('رجوع');
  await value('المبلغ','0');
  await click('مراجعة الصرف');
  expect(host.querySelector('[data-zero-spend]'),'تنبيه الصفر رجع').not.toBeNull();
  expect(ackBox().checked,'الموافقة رجعت فاضية').toBe(false);
  expect(confirmButton().disabled,'مقفول تاني بعد تغيير المبلغ').toBe(true);
 });

 it('الحساب الإعلاني جزء من الهدف: تأكيد على حساب مايصحّش لحساب تاني',async()=>{
  await render();
  await click('الصرف الإعلاني');
  await fillAd(acc1,'0');
  await click('مراجعة الصرف');
  await ack();
  expect(confirmButton().disabled,'مفتوح على الحساب الأول').toBe(false);
  await click('رجوع');
  await value('الحساب الإعلاني',acc2);
  await click('مراجعة الصرف');
  expect(host.querySelector('[data-zero-spend]'),'لسه صفر').not.toBeNull();
  expect(ackBox().checked,'الموافقة اتصفّرت مع تغيير الحساب').toBe(false);
  expect(confirmButton().disabled,'مقفول على الحساب التاني').toBe(true);
 });

 it('نفس الهدف من غير أي تغيير: الموافقة تفضل زي ما هي (مش بتتصفّر على كل render)',async()=>{
  await render();
  await click('الصرف الإعلاني');
  await fillAd(acc1,'0');
  await click('مراجعة الصرف');
  await ack();
  await click('رجوع');
  await click('مراجعة الصرف');
  expect(ackBox().checked,'الموافقة فضلت').toBe(true);
  expect(confirmButton().disabled).toBe(false);
 });
});
