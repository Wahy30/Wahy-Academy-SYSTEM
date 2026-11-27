import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe,expect,it,vi } from 'vitest';
import { CorrectionAmount } from '../../modules/billing/ui/credit-note/CorrectionPreview';
import { moneyText } from '../../modules/billing/ui/money';
describe('credit note presentation',()=>{it.each([['USD',5000],['EGP',8000],['EGP',null]] as const)('renders %s amount %s without a fallback zero',async(currency,amount)=>{
 const host=document.createElement('div'),root=createRoot(host);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 try{await act(async()=>root.render(<dl><CorrectionAmount label="قيمة الإشعار الدائن" amount={amount} currency={currency}/></dl>));
 expect(host.querySelector('.correction-amount dt')?.textContent).toBe('قيمة الإشعار الدائن');expect(host.querySelector('.correction-amount dd')?.textContent).toBe(moneyText(amount,currency));expect(host.querySelector<HTMLElement>('.correction-amount bdi')?.dir).toBe('ltr');if(amount===null)expect(host.querySelector('.correction-amount dd')?.textContent).toBe('غير متاح');
 }finally{await act(async()=>root.unmount());vi.unstubAllGlobals();}
});});
