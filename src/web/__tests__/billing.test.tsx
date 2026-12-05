import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Billing } from '../../modules/billing/ui/Billing';
import { PaymentForm } from '../../modules/billing/ui/PaymentForm';
import { canOpenPage } from '../access';
import type { Me } from '../api';
import { billingGaps, decide, invoices, record, requests, type Draft, type Invoice, type PaymentRequest } from '../../modules/billing/ui/client';
import { moneyText, parseMinor, splitMatches } from '../../modules/billing/ui/money';
const id='01ARZ3NDEKTSV4RRFFQ69G5FAV',family='01ARZ3NDEKTSV4RRFFQ69G5FAW',payment='01ARZ3NDEKTSV4RRFFQ69G5FAX';
const owner:Me={user:{id:'fictional-owner',name:'مالك تجريبي',username:'fake',role:'owner',totp_enabled:true,mfa_required:true},permissions:['billing.read','billing.recordPayment','settings.manage']};
const sales:Me={...owner,user:{...owner.user,id:'fictional-sales',role:'sales'},permissions:['billing.recordPayment','families.read']};
const invoice:Invoice={id,family_id:family,period_start:'2026-11-01',period_end:'2026-12-01',due_date:'2026-11-10',currency:'USD',total:4800,status:'partial',reference:'INV-Q69G5FAV'};
const response=(data:unknown)=>new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
const noDrafts=(f:(url:string)=>Response|Promise<Response>)=>vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[]}):f(url));
describe('billing screen pilot',()=>{
  let host:HTMLDivElement,root:Root;
  beforeEach(()=>{vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);host=document.createElement('div');document.body.append(host);root=createRoot(host);});
  afterEach(async()=>{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();});
  const waitForPanel = () => act(async () => {
    await vi.waitFor(() => expect(host.querySelector('.o_control_panel')).toBeTruthy());
  });
  it('converts exact minor units and never negative zero',()=>{expect(parseMinor('48٫01')).toBe(4801);expect(parseMinor('0.009')).toBeNull();expect(parseMinor('90071992547409.91')).toBe(Number.MAX_SAFE_INTEGER);expect(parseMinor('90071992547409.92')).toBeNull();expect(parseMinor('-0')).toBeNull();expect(moneyText(-0,'EGP')).toBe(moneyText(0,'EGP'));expect(moneyText(4800,'USD')).toContain('USD');expect(moneyText(1.2,'USD')).toBe('غير متاح');expect(splitMatches(4800,[{invoice_id:id,amount:4800}])).toBe(true);expect(splitMatches(4800,[{invoice_id:id,amount:2400},{invoice_id:id,amount:2400}])).toBe(false);});
  it('hides the page and reads for sales and aggregate-only actors',async()=>{const fetch=vi.fn();vi.stubGlobal('fetch',fetch);expect(canOpenPage(sales,'billing')).toBe(false);expect(canOpenPage({...sales,user:{...sales.user,role:'marketing'},permissions:['billing.revenueAggregate']},'billing')).toBe(false);await act(async()=>root.render(<Billing me={sales}/>));expect(fetch).not.toHaveBeenCalled();await expect(invoices(sales,new AbortController().signal)).rejects.toMatchObject({status:403});});
  it('renders actual amounts and status, with explicit missing data',async()=>{const fetch=noDrafts(()=>response({rows:[invoice],next_cursor:null}));vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<Billing me={owner}/>));expect(host.textContent).toContain(moneyText(4800,'USD'));expect(host.textContent).toContain('مسددة جزئيًا');expect(host.textContent).toContain('الرصيد غير متوفر');expect(billingGaps.remaining(invoice)).toBeNull();expect(fetch.mock.calls.filter(c=>!String(c[0]).includes('/billing/invoice-drafts'))).toHaveLength(1);});
  it('shares invoice search, filters, grouping, view and cursor state through the control panel', async () => {
    const favoriteKey = `wahy.control-panel.billing-invoices.${owner.user.id}`;
    const reference = 'INV/2026/00001';
    const fetch = noDrafts(url => {
      const params = new URL(url, 'https://example.test').searchParams;
      return response({
        rows: [{ ...invoice, reference }],
        next_cursor: params.has('cursor') || params.has('reference') ? null : payment,
      });
    });
    const params = () => fetch.mock.calls.filter(([url]) => url.includes('/billing/invoices'))
      .map(([url]) => new URL(url, 'https://example.test').searchParams);
    const setInput = (input: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const select = (index: number, value: string) => {
      const field = host.querySelectorAll('select')[index]!;
      field.value = value;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const button = (label: string) => [...host.querySelectorAll('button')].find(node => (node.getAttribute('aria-label') ?? node.textContent) === label)!;
    vi.stubGlobal('fetch', fetch);
    try {
      await act(async () => root.render(<Billing me={owner} />));
      await waitForPanel();
      const switchView = (name: string) => host.querySelector<HTMLButtonElement>(`.o_switch_view[aria-label="${name}"]`)!.click();
      expect(host.querySelector('.o_control_panel_main .wahy-odoo-search input')).toBeTruthy();
      await act(async () => button('التالية').click());
      expect(params().at(-1)?.get('cursor')).toBe(payment);

      await act(async () => setInput(host.querySelector('input[type=search]')!, 'inv/٢٠٢٦/٠٠٠٠١'));
      expect(params().at(-1)?.get('cursor')).toBe(payment);
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 365)); });
      expect(params().at(-1)?.get('reference')).toBe(reference);
      expect(params().at(-1)?.has('cursor')).toBe(false);

      await act(async () => select(0, 'partial'));
      expect(params().at(-1)?.get('status')).toBe('partial');
      await act(async () => select(1, 'status'));
      await act(async () => switchView('بطاقات'));
      expect(host.querySelector('.billing-invoice-group h4')?.textContent).toBe('مدفوعة جزئيًا');
      expect(host.querySelector('.billing-row-card')).toBeTruthy();
      expect(host.querySelector('.billing-desktop-rows')).toBeNull();

      await act(async () => {
        host.querySelector('.control-panel-filter-menu')!.setAttribute('open', '');
        host.querySelector('.control-panel-favorites')!.setAttribute('open', '');
        setInput(host.querySelector('.control-panel-favorites input')!, 'الفواتير الجزئية');
      });
      await act(async () => button('حفظ').click());
      expect(localStorage.getItem(favoriteKey)).not.toContain(reference);
      await act(async () => switchView('جدول'));
      expect(host.querySelector('.billing-row-card')).toBeNull();
      await act(async () => button('الفواتير الجزئية').click());
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 365)); });
      expect(host.querySelector('input[type=search]')).toHaveProperty('value', '');
      expect(host.querySelector('.billing-row-card')).toBeTruthy();
      expect(params().at(-1)?.has('reference')).toBe(false);

      await act(async () => root.render(null));
      await act(async () => root.render(<Billing me={owner} />));
      await waitForPanel();
      await act(async () => button('الفواتير الجزئية').click());
      expect(host.querySelectorAll('select')[0]).toHaveProperty('value', 'partial');
      expect(host.querySelector('.billing-row-card')).toBeTruthy();
    } finally {
      localStorage.removeItem(favoriteKey);
    }
  });

  it('invoice row carries the void / return-to-draft entry point (moved out of the image dialog)',async()=>{
    // قرار أحمد 3 Dec 2026 (رِلي المنسق 1:02 ص): النافذة للعرض بس، والإجراءين على صف الفاتورة لحد ما صفحة الفاتورة تتشال.
    const fetch=noDrafts(()=>response({rows:[invoice],next_cursor:null}));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<Billing me={owner}/>));
    const labels=()=>Array.from(host.querySelectorAll('button')).map(b=>b.textContent);
    expect(labels()).toContain('إرجاع لمسودة');
    expect(labels()).toContain('فتح الفاتورة / صورة');
  });
  it('provides desktop tables and mobile row cards with labelled values, actions and one gap note',async()=>{
    const row:PaymentRequest={id,family_id:family,amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z',status:'pending',created_by:'user:fictional-other',reason_code:null,confirmed_payment_id:null,allocations:[{invoice_id:id,amount:4800}]};
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[]}):response({rows:url.includes('/billing/payment-requests')?[row]:url.includes('/billing/payments')?[{id:payment,family_id:family,kind:'payment',amount:4800,currency:'USD',paid_at:row.paid_at}]:[invoice,{...invoice,id:payment,reference:'INV-Q69G5FAX'}],next_cursor:null}));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<Billing me={owner}/>));
    const cards=()=>Array.from(host.querySelectorAll('.billing-mobile-rows .billing-row-card'));
    const labels=(card:Element)=>Array.from(card.querySelectorAll('dt')).map(d=>d.textContent);
    const click=async(label:string)=>{const b=Array.from(host.querySelectorAll<HTMLButtonElement>('nav.billing-tabs button')).find(b=>b.textContent===label)!;await act(async()=>b.click());};
    expect(host.querySelector('.billing-desktop-rows table')?.getAttribute('aria-label')).toBe('الفواتير');expect(cards()).toHaveLength(2);expect(cards()[0]?.querySelector('header')?.textContent).toBe('غير متاحفاتورة INV-Q69G5FAV');expect(cards()[0]?.querySelector('header')?.textContent).not.toContain(id);expect(host.querySelector('.billing-desktop-rows [data-id]')?.getAttribute('data-id')).toBe(id);expect(host.querySelector('.billing-desktop-rows')?.textContent).not.toContain(id);expect(host.querySelector('.billing-desktop-rows')?.textContent).toContain('فاتورة INV-'+id.slice(-8)); // Gemini 118: رقم الفاتورة نفسه لينك ظاهر — المعرّف الكامل ممنوعexpect(cards()[0]?.querySelector('dl .billing-money')?.textContent).toBe(moneyText(4800,'USD'));expect(labels(cards()[0]!)).toEqual(['قيمة الفاتورة','الاستحقاق','الحالة','المتبقي']);expect([...cards()[0]!.querySelectorAll('footer button')].map(b=>b.textContent)).toEqual(['فتح الفاتورة / صورة','تسجيل دفعة']);expect(host.querySelectorAll('.billing-table-note')).toHaveLength(1);expect(cards()[0]?.querySelector('.billing-unavailable-inline')?.textContent).toBe('غير متاح');expect(host.querySelector('.billing-desktop-rows .billing-unavailable')).toBeNull();
    await click('المدفوعات');expect(host.querySelector('.billing-desktop-rows table')?.getAttribute('aria-label')).toBe('المدفوعات');expect(labels(cards()[0]!)).toEqual(['رقم الدفعة','المبلغ','تاريخ الدفع (القاهرة)','النوع']);expect(host.querySelector('.billing-list-heading button')?.textContent).toBe('تحديث');expect(cards()[0]?.querySelector('footer button')?.textContent).toBe('عرض التخصيص');
    await click('طلبات الدفع');expect(host.querySelector('.billing-desktop-rows table')?.getAttribute('aria-label')).toBe('طلبات الدفع');expect(labels(cards()[0]!)).toEqual(['المبلغ','تاريخ الدفع (القاهرة)','الحالة']);expect(Array.from(cards()[0]!.querySelectorAll('footer button')).map(b=>b.textContent)).toEqual(['التفاصيل','تأكيد','رفض']);
  });
  it('shows open drafts as «مسودة» rows with no number (a draft has no invoice number) and keeps them out of the invoice counts',async()=>{
    const draftId='01ARZ3NDEKTSV4RRFFQ69G5FB1';
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[{id:draftId,family_id:family,family_name:'أسرة مسودة',due_date:'2026-12-10',currency:'USD',total:9000,status:'draft'}]}):response({rows:[{...invoice,status:'open'}],next_cursor:null}));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<Billing me={owner}/>));
    expect(host.textContent).toContain('أسرة مسودة');expect(host.textContent).toContain('مسودة');expect(host.textContent).not.toContain('INV-'+draftId.slice(-8));expect(host.textContent).toContain('لسه ما اتحسبش');expect(host.textContent).not.toContain('مسودة، لسه ما اتحسبش');expect(host.textContent).not.toContain(draftId);
    expect(host.querySelector('.billing-summary')?.textContent).toContain('فواتير الصفحة1');
    await waitForPanel();
    const opt=[...host.querySelectorAll('option')].map(o=>o.textContent);expect(opt).toContain('مسودة');
    const sel=host.querySelector('select') as HTMLSelectElement;await act(async()=>{sel.value='draft';sel.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(host.textContent).toContain('أسرة مسودة');expect(host.textContent).not.toContain('فتح الفاتورة / صورة');
  });
  it('a family without a name reads «أسرة بدون اسم» on the invoice and payment cards, never «غير متاح»',async()=>{
    const meF:Me={...owner,permissions:[...owner.permissions,'families.read']};
    const fam={id:family,parent_name:null,source_key:'',stage_key:'new',priority:null,next_step:'',next_step_at:'',assignee_id:'fictional-owner',out_of_market:false,contact_opt_out:false,ads_opt_out:false,timezone:null,updated_at:'2026-11-01T00:00:00.000Z'};
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[]}):url.includes('/families')?response({families:[fam],next_cursor:null}):response({rows:url.includes('/billing/payments')?[{id:payment,family_id:family,kind:'payment',amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z'}]:[{...invoice,family_name:null}],next_cursor:null}));
    vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<Billing me={meF}/>));await act(async()=>{});
    const famCells=()=>Array.from(host.querySelectorAll('.billing-family')).map(e=>e.textContent);
    expect(famCells().some(h=>h==='أسرة بدون اسم')).toBe(true);expect(famCells().some(h=>h?.includes('غير متاح'))).toBe(false);
    const tabBtn=Array.from(host.querySelectorAll<HTMLButtonElement>('nav.billing-tabs button')).find(b=>b.textContent==='المدفوعات')!;
    await act(async()=>tabBtn.click());await act(async()=>{});
    expect(famCells().some(h=>h==='أسرة بدون اسم')).toBe(true);expect(famCells().some(h=>h?.includes('غير متاح'))).toBe(false);
  });
  it('family name on cards: stored record first; erased/unnamed/unknown are three different words',async()=>{
    const meF:Me={...owner,permissions:[...owner.permissions,'families.read']};
    const famDir={id:family,parent_name:null,source_key:'',stage_key:'new',priority:null,next_step:'',next_step_at:'',assignee_id:'fictional-owner',out_of_market:false,contact_opt_out:false,ads_opt_out:false,timezone:null,updated_at:'2026-11-01T00:00:00.000Z'};
    const famB='01ARZ3NDEKTSV4RRFFQ69G5FB2',famC='01ARZ3NDEKTSV4RRFFQ69G5FB3',famD='01ARZ3NDEKTSV4RRFFQ69G5FB4';
    const inv2='01ARZ3NDEKTSV4RRFFQ69G5FC2',inv3='01ARZ3NDEKTSV4RRFFQ69G5FC3',inv4='01ARZ3NDEKTSV4RRFFQ69G5FC4';
    const rows=[
      {...invoice,family_name:null,family_name_state:'unnamed'},
      {...invoice,id:inv2,family_id:famB,family_name:'اسم من سجل الفاتورة',family_name_state:'named'},
      {...invoice,id:inv3,family_id:famC,family_name:null,family_name_state:'erased'},
      {...invoice,id:inv4,family_id:famD,family_name:null},
    ];
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[]}):url.includes('/families')?response({families:[famDir],next_cursor:null}):response({rows,next_cursor:null}));
    vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<Billing me={meF}/>));await act(async()=>{});
    const famCells=()=>Array.from(host.querySelectorAll('.billing-family')).map(e=>e.textContent);
    // الاسم المخزن، حتى لو الأسرة مش في صفحة الدليل المحمّلة (الباجينيشن)
    expect(famCells()).toContain('اسم من سجل الفاتورة');
    // مجهولة الهوية ≠ بلا اسم ≠ الدليل لسه ما اتحمّلش/مش في الصفحة
    expect(famCells()).toContain('مخفي بطلب صاحبه');
    // كل صف بيتعرض مرتين (جدول + كروت) في ResponsiveRows
    expect(famCells().filter(h=>h==='أسرة بدون اسم')).toHaveLength(2);
    expect(famCells().filter(h=>h==='غير متاح')).toHaveLength(2);
    expect(famCells().filter(h=>h==='مخفي بطلب صاحبه')).toHaveLength(2);
  });
  // Ahmed 2:20: the invoice title itself must be tappable — a draft opens the draft editor, an issued invoice opens its detail dialog.
  it('invoice titles are tappable: draft opens the editor, issued opens the detail dialog',async()=>{
    const draftId='01ARZ3NDEKTSV4RRFFQ69G5FB2',spy=vi.fn();
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[{id:draftId,family_id:family,family_name:'أسرة مسودة',due_date:'2026-12-10',currency:'USD',total:9000,status:'draft'}]}):response({rows:[{...invoice,status:'open'}],next_cursor:null}));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<Billing me={owner} onOpenDraftEditor={spy}/>));
    const headings=()=>Array.from(host.querySelectorAll<HTMLButtonElement>('button.billing-heading-link'));
    const draftLink=headings().find(b=>b.textContent==='أسرة مسودة');expect(draftLink).toBeDefined();
    await act(async()=>draftLink!.click());expect(spy).toHaveBeenCalledWith(family,draftId);
    const draftEdit=[...host.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent==='تعديل المسودة');expect(draftEdit).toBeDefined();
    const issuedLink=headings().find(b=>b.textContent==='غير متاح');expect(issuedLink).toBeDefined();
    HTMLDialogElement.prototype.showModal||=function(this:HTMLDialogElement){this.setAttribute('open','');};HTMLDialogElement.prototype.close||=function(this:HTMLDialogElement){this.removeAttribute('open');};
    await act(async()=>issuedLink!.click());
    expect(window.location.hash).toBe('#/billing/'+id);
  });
  it('sales form never calls invoice or payment lists',async()=>{const fetch=vi.fn();vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<PaymentForm me={sales} mode="request" fixedFamily={{id:family,parent_name:'أسرة تجريبية'}}/>));expect(host.textContent).toContain('اختيار الفواتير للمبيعات لسه غير متاح');expect(host.textContent).toContain('وسيلة الدفع');expect(fetch).not.toHaveBeenCalled();await expect(requests(sales,new AbortController().signal)).rejects.toMatchObject({status:403});});
  it('shows historical allocation gap without calling a fictional endpoint',async()=>{const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[]}):response({rows:url.includes('/billing/payments')?[{id:payment,family_id:family,kind:'payment',amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z'}]:[invoice],next_cursor:null}));vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<Billing me={owner}/>));const click=async(label:string)=>{const b=Array.from(host.querySelectorAll('button')).find(b=>b.textContent===label);expect(b).toBeDefined();await act(async()=>b!.click());};await click('المدفوعات');await click('عرض التخصيص');expect(host.textContent).toContain('تفاصيل تخصيص الدفعات السابقة');expect(fetch.mock.calls.filter(c=>!String(c[0]).includes('/billing/invoice-drafts'))).toHaveLength(2);});
  it('forbids self-decision and sales decision before fetching',async()=>{const row:PaymentRequest={id,family_id:family,amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z',status:'pending',created_by:'user:'+owner.user.id,reason_code:null,confirmed_payment_id:null,allocations:[{invoice_id:id,amount:4800}]};const fetch=vi.fn();vi.stubGlobal('fetch',fetch);await expect(decide(owner,row,'confirm',{},new AbortController().signal)).rejects.toMatchObject({status:403});await expect(decide(sales,row,'reject',{reason_code:'other'},new AbortController().signal)).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();});
  it('record requires admin and validates allocation acknowledgement',async()=>{const draft:Draft={family_id:family,amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z',idempotency_key:'00000000-0000-4000-8000-000000000001',allocations:[{invoice_id:id,amount:4800}]};const fetch=vi.fn(async()=>response({payment_id:payment,amount:4800,currency:'USD',allocations:[{invoice_id:id,amount:4700,status:'paid'}]}));vi.stubGlobal('fetch',fetch);await expect(record(sales,draft,new AbortController().signal)).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();await expect(record(owner,draft,new AbortController().signal)).rejects.toMatchObject({status:500});});
});
