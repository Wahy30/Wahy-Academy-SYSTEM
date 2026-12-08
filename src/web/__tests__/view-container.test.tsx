import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ViewContainer } from '../ui/ViewContainer';
import { Billing } from '../../modules/billing/ui/Billing';
import type { Me } from '../api';
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it('the shared container preserves its child and applies full-width only to form mode', async () => {
  await act(async () => root.render(<ViewContainer view="list"><input defaultValue="draft" /></ViewContainer>));
  const input = host.querySelector('input')!, section = host.querySelector('section')!; input.value = 'edited';
  expect(section.dataset.view).toBe('list');expect(section.classList.contains('wahy-view-container')).toBe(true);
  await act(async () => root.render(<ViewContainer view="form"><input defaultValue="draft" /></ViewContainer>));
  expect(host.querySelector('section')).toBe(section);expect(section.dataset.view).toBe('form');expect(host.querySelector('input')).toBe(input);expect(input.value).toBe('edited');
  const css = readFileSync(new NodeURL('../ui/ViewContainer.css', import.meta.url), 'utf8');
  expect(css).toMatch(/\.wahy-view-container\[data-view="form"\]\s*\{[^}]*max-width:none/);expect(css).not.toContain('[data-view="list"]');
});
const id='01ARZ3NDEKTSV4RRFFQ69G5FAV',family='01ARZ3NDEKTSV4RRFFQ69G5FAW',payment='01ARZ3NDEKTSV4RRFFQ69G5FAX';
const owner:Me={user:{id:'fictional-owner',name:'مالك تجريبي',username:'fake',role:'owner',totp_enabled:true,mfa_required:true},permissions:['billing.read','billing.recordPayment','settings.manage']};
const invoice={id,family_id:family,period_start:'2026-11-01',period_end:'2026-12-01',due_date:'2026-11-10',currency:'USD',total:4800,status:'partial',reference:'INV-Q69G5FAV'};
const request={id,family_id:family,amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z',status:'pending',created_by:'user:fictional-other',reason_code:null,confirmed_payment_id:null,confirmed_payment_reference:null,created_at:'2026-11-12T12:00:00.000Z',allocations:[{invoice_id:id,amount:4800}]};
it.each([['invoices','الفواتير'],['payments','المدفوعات'],['requests','طلبات الدفع']] as const)('Billing %s retains the legacy list panel and real rows', async (tab,label) => {
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>new Response(JSON.stringify({rows:url.includes('/billing/invoice-drafts')?[]:url.includes('/billing/payment-requests')?[request]:url.includes('/billing/payments')?[{id:payment,family_id:family,kind:'payment',amount:4800,currency:'USD',paid_at:request.paid_at}]:[invoice],next_cursor:null}),{headers:{'content-type':'application/json'}})));
  await act(async()=>root.render(<Billing me={owner} initialTab={tab}/>));
  expect(host.querySelector('.billing-screen .wahy-view-container')?.getAttribute('data-view')).toBe('list');
  // القايمة بتترسم جوه حاوية العرض في وضع list. غلاف `.billing-panel` اتشال من قوايم الفواتير (list.css
  // بتلغي شكله في وضع القايمة أصلاً)، فالتست بقى بيتأكد من الجدول الحقيقي وصفوفه مش من الغلاف.
  expect(host.querySelector(`.wahy-view-container table[aria-label="${label}"]`)).not.toBeNull();
  expect(host.querySelector('.wahy-view-container tbody tr')).not.toBeNull();expect(host.querySelector('.wahy-form-view')).toBeNull();
});
it('opening and closing a real invoice selects the form and restores the invoice list', async () => {
  const previousHash=window.location.hash;
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>new Response(JSON.stringify(url.includes('/page')?{invoice:{...invoice,subtotal:4800,discount_total:0},reference:invoice.reference,family_name:'أسرة تجريبية',lines:[],actions:{},balances:null,payments:[],credit_notes:[],chatter:[],notes:[]}:url.includes('/billing/invoice-drafts')?{rows:[]}:{rows:url.includes('/chatter/')?[]:[invoice],next_cursor:null}),{headers:{'content-type':'application/json'}})));
  try {
    await act(async()=>root.render(<Billing me={owner} initialInvoiceId={id}/>));
    expect(host.querySelector('.billing-screen .wahy-view-container')?.getAttribute('data-view')).toBe('form');expect(host.querySelector('.wahy-view-container .lv-table')).toBeNull();
    expect(host.querySelector('.wahy-form-sheet .invoice-title-wrap')?.textContent).toContain(invoice.reference);
    const close=Array.from(host.querySelectorAll<HTMLButtonElement>('.wahy-form-statusbar button')).find(b=>b.textContent==='إغلاق')!;
    await act(async()=>close.click());expect(host.querySelector('.billing-screen .wahy-view-container')?.getAttribute('data-view')).toBe('list');expect(host.querySelector('.wahy-view-container .lv-table')).not.toBeNull();
  } finally { window.history.replaceState(window.history.state,'',previousHash||window.location.pathname); }
});
