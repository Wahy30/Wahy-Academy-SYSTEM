import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe,expect,it,vi } from 'vitest';
import { InvoicePreview } from '../../modules/billing/ui/invoice/InvoicePreview';
import { moneyText } from '../../modules/billing/ui/money';
import type { Facts,FamilyData } from '../../modules/billing/ui/invoice/types';
const data:FamilyData={family:{id:'fictional-family',name:'أسرة تجريبية'},subscriptions:[],limitReached:false};
const facts:Facts={family_id:data.family.id,period_start:'2026-10-01',period_end:'2026-11-01',due_date:'2026-10-15',currency:'USD',subtotal:4800,discount_mode:'amount',discount_value:0,invoice_discount:0,discount_total:0,total:4800,cap_bps:1250,lines:[]};
describe('invoice presentation',()=>{it.each([['preview','معاينة · غير محفوظة'],['draft','مسودة محفوظة'],['issued','صادرة · ليست إيصال سداد']] as const)('promotes the existing total and %s status',async(status,label)=>{
 const host=document.createElement('div'),root=createRoot(host);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
 try{await act(async()=>root.render(<InvoicePreview facts={facts} data={data} edits={{}} status={status}/>));const hero=host.querySelector('.invoice-hero')!;
 expect(hero.getAttribute('data-status')).toBe(status);expect(hero.querySelector('.invoice-status')?.textContent).toBe(label);expect(hero.querySelector('.invoice-total dd')?.textContent).toBe(moneyText(4800,'USD'));expect(hero.querySelector('bdi')?.dir).toBe('ltr');expect(host.querySelectorAll('.invoice-total')).toHaveLength(1);expect(host.querySelectorAll('details[open]')).toHaveLength(0);
 }finally{await act(async()=>root.unmount());vi.unstubAllGlobals();}
});});
