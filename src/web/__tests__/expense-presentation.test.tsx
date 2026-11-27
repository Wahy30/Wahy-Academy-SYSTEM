import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe,expect,it,vi } from 'vitest';
import { ExpenseAmountHero } from '../../modules/billing/ui/Expenses';
import { moneyText } from '../../modules/billing/ui/money';
describe('expense presentation',()=>{it.each([['USD',4801],['EGP',0],['EGP',null]] as const)('displays %s amount %s without inferring payment',async(currency,amount)=>{
 const host=document.createElement('div'),root=createRoot(host);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 try{await act(async()=>root.render(<ExpenseAmountHero label="قيمة المصروف" amount={amount} currency={currency} status="مصروف مؤكد" paymentStatus="غير متاح"/>));
 expect(host.querySelector('.expense-total .billing-money')?.textContent).toBe(moneyText(amount,currency));expect(host.querySelector<HTMLElement>('.expense-total bdi')?.dir).toBe('ltr');expect(host.querySelector('.expense-status')?.textContent).toBe('مصروف مؤكد');expect(host.querySelector('.expense-payment-status')?.textContent).toBe('حالة السداد: غير متاح');if(amount===null)expect(host.querySelector('.billing-money')?.textContent).toBe('غير متاح');
 }finally{await act(async()=>root.unmount());vi.unstubAllGlobals();}
});});
