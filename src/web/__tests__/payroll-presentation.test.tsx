import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe,expect,it,vi } from 'vitest';
import { PayrollAmount } from '../../modules/billing/ui/Payroll';
import { moneyText } from '../../modules/billing/ui/money';
describe('payroll amount presentation',()=>{it.each([['EGP',450001],['USD',0],['USD',null]] as const)('renders %s amount %s without a fallback zero',async(currency,amount)=>{
 const host=document.createElement('div'),root=createRoot(host);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 try{await act(async()=>root.render(<dl><PayrollAmount amount={amount} currency={currency}/></dl>));
 expect(host.querySelector('.payroll-amount dt')?.textContent).toBe('قيمة الاستحقاق');expect(host.querySelector('.payroll-amount dd')?.textContent).toBe(moneyText(amount,currency));expect(host.querySelector<HTMLElement>('.payroll-amount bdi')?.dir).toBe('ltr');if(amount===null)expect(host.querySelector('.payroll-amount dd')?.textContent).toBe('غير متاح');
 }finally{await act(async()=>root.unmount());vi.unstubAllGlobals();}
});});
