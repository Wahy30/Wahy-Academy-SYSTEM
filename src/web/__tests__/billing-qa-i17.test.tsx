// QA-I17: «مراجعة الدفعة» explains what is missing, and an amount above the invoice remaining is caught before the server's uniform 409.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PaymentForm, formProblem } from '../../modules/billing/ui/PaymentForm';
import type { Me } from '../api';
import type { Invoice } from '../../modules/billing/ui/client';
import { moneyText } from '../../modules/billing/ui/money';
const id='01ARZ3NDEKTSV4RRFFQ69G5FAV',family='01ARZ3NDEKTSV4RRFFQ69G5FAW';
const owner:Me={user:{id:'fictional-owner',name:'مالك تجريبي',username:'fake',role:'owner',totp_enabled:true,mfa_required:true},permissions:['billing.read','billing.recordPayment','settings.manage']};
const invoice:Invoice={id,family_id:family,period_start:'2026-11-01',period_end:'2026-12-01',due_date:'2026-11-23',currency:'USD',total:4000,status:'open',family_name:'أسرة تجريبية',paid_amount:0,remaining:4000};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
describe('QA-I17 payment form',()=>{
  let host:HTMLDivElement,root:Root,posts:unknown[];
  beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);posts=[];
    if(!HTMLDialogElement.prototype.showModal)HTMLDialogElement.prototype.showModal=function(){this.open=true;};if(!HTMLDialogElement.prototype.close)HTMLDialogElement.prototype.close=function(){this.open=false;};
    vi.stubGlobal('fetch',vi.fn(async(_u:string,init?:RequestInit)=>{if(init?.method==='POST'){posts.push(JSON.parse(String(init.body)));return json({payment_id:'01ARZ3NDEKTSV4RRFFQ69G5FAX',amount:4000,currency:'USD',allocations:[{invoice_id:id,amount:4000,status:'paid'}]});}return json({rows:[invoice],next_cursor:null});}));});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  const set=(el:HTMLInputElement,v:string)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};
  const button=(text:string)=>Array.from(document.querySelectorAll('button')).find(b=>b.textContent===text);
  const amounts=()=>Array.from(host.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]'));
  const open=()=>act(async()=>root.render(<PaymentForm me={owner} mode="record" fixedFamily={{id:family,parent_name:'أسرة تجريبية'}} initialInvoice={invoice}/>));
  const review=()=>act(async()=>host.querySelector('form')!.requestSubmit());
  it('turns off silent native validation and names the empty field',async()=>{
    await open();expect(host.querySelector('form')!.noValidate).toBe(true);
    await review();expect(host.textContent).toContain('اكتب مبلغ الدفعة.');expect(button('تسجيل الدفعة')).toBeUndefined();
    await act(async()=>set(amounts()[0]!,'40'));await review();expect(host.textContent).toContain('اكتب مبلغ التخصيص ١.'.replace('١','1'));expect(posts).toHaveLength(0);
  });
  it('shows the remaining in the invoice choice and refuses an amount above it before sending',async()=>{
    await open();expect(host.querySelectorAll('select')[1]?.textContent).toContain('المتبقي '+moneyText(4000,'USD'));
    await act(async()=>{set(amounts()[0]!,'4000');set(amounts()[1]!,'4000');});await review();
    expect(host.textContent).toContain('أكبر من المتبقي على الفاتورة ('+moneyText(4000,'USD')+')');expect(button('تسجيل الدفعة')).toBeUndefined();expect(posts).toHaveLength(0);
    await act(async()=>{set(amounts()[0]!,'40');set(amounts()[1]!,'40');});await review();
    await act(async()=>button('تسجيل الدفعة')!.click());expect(posts).toHaveLength(1);expect(posts[0]).toMatchObject({amount:4000,allocations:[{invoice_id:id,amount:4000}]});expect(host.textContent).toContain('تم تسجيل الدفعة');
  });
  it('gives a specific message for each missing or wrong field',()=>{
    const base={family,currency:'USD' as const,total:4000,paidAt:'2026-12-01T10:00:00.000Z',amountText:'40',lines:[{id:'0',invoice:id,amount:'40'}],allocations:[{invoice_id:id,amount:4000}],choices:[invoice]};
    expect(formProblem(base)).toBe('');
    expect(formProblem({...base,family:''})).toBe('اختار الأسرة.');
    expect(formProblem({...base,currency:''})).toBe('اختار العملة.');
    expect(formProblem({...base,total:null,amountText:'abc'})).toContain('مبلغ الدفعة مش صحيح');
    expect(formProblem({...base,paidAt:null})).toBe('اختار تاريخ ووقت الدفع.');
    expect(formProblem({...base,lines:[{id:'0',invoice:'',amount:'40'}],allocations:[{invoice_id:'',amount:4000}]})).toBe('اختار الفاتورة 1.');
    expect(formProblem({...base,total:5000})).toContain('لازم يساوي مبلغ الدفعة');
    expect(formProblem({...base,choices:null,total:400000,allocations:[{invoice_id:id,amount:400000}],lines:[{id:'0',invoice:id,amount:'4000'}]})).toBe('');
  });
});
