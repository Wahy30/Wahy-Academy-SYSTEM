// QA-I13 + invoice list: equal second installment can be confirmed by a person; list shows family name and remaining.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Billing } from '../../modules/billing/ui/Billing';
import { PaymentForm } from '../../modules/billing/ui/PaymentForm';
import type { Me } from '../api';
import { DUPLICATE_PREFIX, DUPLICATE_WARNING, billingGaps, type Invoice } from '../../modules/billing/ui/client';
import { moneyText } from '../../modules/billing/ui/money';
const id='01ARZ3NDEKTSV4RRFFQ69G5FAV',family='01ARZ3NDEKTSV4RRFFQ69G5FAW',payment='01ARZ3NDEKTSV4RRFFQ69G5FAX';
const owner:Me={user:{id:'fictional-owner',name:'مالك تجريبي',username:'fake',role:'owner',totp_enabled:true,mfa_required:true},permissions:['billing.read','billing.recordPayment','settings.manage']};
const invoice:Invoice={id,family_id:family,period_start:'2026-11-01',period_end:'2026-12-01',due_date:'2026-11-10',currency:'USD',total:24000,status:'partial',family_name:'أسرة تجريبية',paid_amount:12000,remaining:12000};
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
describe('QA-I13 and invoice list',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);
    if(!HTMLDialogElement.prototype.showModal)HTMLDialogElement.prototype.showModal=function(){this.open=true;};if(!HTMLDialogElement.prototype.close)HTMLDialogElement.prototype.close=function(){this.open=false;};});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  const set=(el:HTMLInputElement,v:string)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};
  const button=(text:string)=>Array.from(document.querySelectorAll('button')).find(b=>b.textContent===text)!;
  it('shows family name and remaining from the invoice list; malformed remaining stays unavailable',async()=>{
    expect(billingGaps.remaining(invoice)).toBe(12000);
    expect(billingGaps.remaining({...invoice,remaining:30000})).toBeNull();
    expect(billingGaps.remaining({...invoice,remaining:undefined})).toBeNull();
    vi.stubGlobal('fetch',vi.fn(async(u:string)=>String(u).includes('/billing/invoices')?json({rows:[invoice],next_cursor:null}):json({families:[],next_cursor:null,rows:[]})));
    await act(async()=>root.render(<Billing me={owner}/>));
    expect(host.querySelector('.billing-family')?.textContent).toBe('أسرة تجريبية');
    // قرار أحمد ٧ ديسمبر ٢٠٢٦ (سكرين شوت: «الأربع عواميد دول شلهم»): عمود «المتبقي» اتشال من جدول
    // الفواتير مع المسدد والرصيد المطبّق وإشعار الدائن. فالتست مابقاش يطلب المتبقي في القايمة —
    // المتبقي بيتحسب في `billingGaps.remaining` وبيظهر على صفحة الفاتورة والتصدير، واللي في القايمة
    // هو قيمة الفاتورة.
    expect(host.textContent).toContain(moneyText(24000,'USD'));
    expect(host.textContent).not.toContain(moneyText(12000,'USD'));
    expect(host.textContent).not.toContain('الرصيد غير متوفر');
  });
  it('a «possible duplicate» warning lets a person confirm a separate installment with the same key',async()=>{
    const bodies:Record<string,unknown>[]=[];
    vi.stubGlobal('fetch',vi.fn(async(u:string,init?:RequestInit)=>{
      if(init?.method==='POST'){const b=JSON.parse(String(init.body));bodies.push(b);
        return b.duplicate_ack?json({payment_id:payment,amount:12000,currency:'USD',allocations:[{invoice_id:id,amount:12000,status:'paid'}]}):json({error:{code:'conflict',message:DUPLICATE_PREFIX+'فيه طلب دفع معلّق رقم 01M8XFXNAAMKZEBG7WKEC323XC بمبلغ 12000 بتاريخ 2026-01-15. تقدر تراجعه، أو تأكّده كدفعة منفصلة.'}},409);}
      return json({rows:[invoice],next_cursor:null});
    }));
    await act(async()=>root.render(<PaymentForm me={owner} mode="record" fixedFamily={{id:family,parent_name:'أسرة تجريبية'}} initialInvoice={invoice}/>));
    const inputs=Array.from(host.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]'));
    await act(async()=>{set(inputs[0]!,'120');set(inputs[1]!,'120');});
    await act(async()=>host.querySelector('form')!.requestSubmit());
    await act(async()=>button('تسجيل الدفعة').click());
    expect(bodies).toHaveLength(1);expect(bodies[0]).not.toHaveProperty('duplicate_ack');
    // قرار المنسق ٧ ديسمبر ٢٠٢٦: التحذير بقى بيسمّي السجل المطابق — والزر لسه بيأكد.
    expect(host.textContent).toContain(DUPLICATE_PREFIX);
    expect(host.textContent).toContain('01M8XFXNAAMKZEBG7WKEC323XC');
    const go=button('سجّلها كدفعة منفصلة');expect(go.disabled).toBe(true);
    await act(async()=>Array.from(host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(c=>c.closest('.billing-gap'))!.click());
    expect(go.disabled).toBe(false);
    await act(async()=>go.click());
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual({...bodies[0],duplicate_ack:true});
    expect(host.textContent).toContain('تم تسجيل الدفعة');
  });
});
