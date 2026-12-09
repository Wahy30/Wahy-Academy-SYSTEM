import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Billing } from '../../modules/billing/ui/Billing';
import { PaymentForm } from '../../modules/billing/ui/PaymentForm';
import { canOpenPage } from '../access';
import { PanelHost } from '../shell/ControlPanel';
import type { Me } from '../api';
import { billingGaps, decide, invoices, record, requests, type Draft, type Invoice, type PaymentRequest } from '../../modules/billing/ui/client';
// قرار 7 ديسمبر 2026: splitMatches اتشال — قاعدة المجموع بقت في splitProblemText بس (نص سبب + تحقق في مكان واحد).
import { MONEY_MAX_TEXT, moneyInputError, moneyProblemText, moneyText, parseMinor, splitProblemText } from '../../modules/billing/ui/money';
import { visible } from './bidi-text';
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
  const waitForToolbar = () => vi.waitFor(async () => {
    await act(async () => {});
    expect(host.querySelector('.wahy-odoo-panel input[type="search"]')).not.toBeNull();
  });
  // عيب QA 7 ديسمبر: خانة المبلغ كانت بتقبل نص ومسافة وفاصلة عشرية وسالب وصفر، والرسالة كانت عامة.
  it('خانة المبلغ بتقول السبب والقيمة المسموحة',()=>{
    const err=(v:string)=>{const p=moneyInputError(v);return p===null?null:moneyProblemText(p);};
    expect(moneyInputError('4800')).toBeNull();
    expect(moneyInputError('4800.50')).toBeNull();
    expect(err('')).toBe('اكتب المبلغ. الخانة مطلوبة.');
    expect(err('0')).toBe('المبلغ لازم يكون أكبر من صفر.');
    expect(err('-5')).toContain('أكبر من صفر');
    expect(err('1 000')).toBe('المبلغ من غير مسافات — اكتبه زي 120.00.');
    expect(err('1,5')).toBe('المبلغ بالفاصلة العشرية (.) مش بالفواصل — اكتبه زي 120.00.');
    expect(err('abc')).toBe('المبلغ لازم يكون رقم، زي 120.00.');
    expect(err('90071992547409.92')).toBe('أكبر مبلغ مسموح '+MONEY_MAX_TEXT+'.');
  });
  it('converts exact minor units and never negative zero',()=>{expect(parseMinor('48٫01')).toBe(4801);expect(parseMinor('0.009')).toBeNull();expect(parseMinor('90071992547409.91')).toBe(Number.MAX_SAFE_INTEGER);expect(parseMinor('90071992547409.92')).toBeNull();expect(parseMinor('-0')).toBeNull();expect(moneyText(-0,'EGP')).toBe(moneyText(0,'EGP'));expect(moneyText(4800,'USD')).toContain('USD');expect(moneyText(1.2,'USD')).toBe('مش متاح');expect(splitProblemText(4800,[{invoice_id:id,amount:4800}],'USD')).toBeNull();expect(splitProblemText(4800,[{invoice_id:id,amount:2400},{invoice_id:id,amount:2400}],'USD')).not.toBeNull();});
  it('hides the page and reads for sales and aggregate-only actors',async()=>{const fetch=vi.fn();vi.stubGlobal('fetch',fetch);expect(canOpenPage(sales,'billing')).toBe(false);expect(canOpenPage({...sales,user:{...sales.user,role:'marketing'},permissions:['billing.revenueAggregate']},'billing')).toBe(false);await act(async()=>root.render(<Billing me={sales}/>));expect(fetch).not.toHaveBeenCalled();await expect(invoices(sales,new AbortController().signal)).rejects.toMatchObject({status:403});});
  it('renders actual amounts and status, with explicit missing data',async()=>{const fetch=noDrafts(()=>response({rows:[invoice],next_cursor:null}));vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<Billing me={owner}/>));expect(host.textContent).toContain(moneyText(4800,'USD'));// قرار 7 ديسمبر 2026: قاموس `settlementLabels` اتوحّد على «مسددة جزئيًا» عشان المطبوع يطابق الشاشات.
  expect(host.textContent).toContain('مسددة جزئيًا');expect(host.textContent).toContain('الرصيد مش متاح');expect(billingGaps.remaining(invoice)).toBeNull();expect(fetch.mock.calls.filter(c=>!String(c[0]).includes('/billing/invoice-drafts'))).toHaveLength(1);});
  it('صف الفاتورة مالوش «إرجاع لمسودة» وهيدر القايمة مالوش أزرار دفع — والصف بيفتح صفحة الفاتورة', async () => {
    const fetch = noDrafts(url => url.endsWith('/document')
      ? response({ invoice: { ...invoice, subtotal: 4800, discount_total: 0 }, family_name: null, paid_amount: 0,
        lines: [{ subscription_id: id, amount: 4800, discount_amount: 0, child_name: null, package_key: null }] })
      : url.endsWith('/page')
        ? response({ invoice: { ...invoice, status: 'open' }, family_name: null, paid_amount: 0, balances: null, payments: null, credit_notes: null, chatter: null, notes: null, actions: {} })
        : response({ rows: [{ ...invoice, status: 'open' }], next_cursor: null }));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(<Billing me={owner} />));
    // قرار اللجنة 7 ديسمبر 2026: + «المسدد» (كاش) + «مخصوم بإشعار دائن» + «رصيد مطبّق» + «حالة المستند» —
    // فصل حالة المستند عن حالة التسوية، ومفيش رقم واحد مدموج.
    // عيب 00239 (7 ديسمبر): الإشعار الدائن والرصيد المطبّق عمودين، ومفيش عمود بيسمّي الرصيد المطبّق «إشعار».
    // 8 ديسمبر 2026: الجدول الافتراضي في الليست بقى `DataTable` (‏`tableLayout='responsive'`)،
    // وبيكتب `aria-label` و`data-density` على `<table>` من غير كلاس. كلاس `lv-table` بقى
    // للموديل المضغوط (`tableLayout='compact'`) بس. الاختبار بيسأل الدوم الحقيقي: العنوان + الأعمدة.
    const heads = Array.from(host.querySelectorAll('table[aria-label="الفواتير"] thead th')).map(t => (t.textContent ?? '').trim());
    // طلب أحمد 7 ديسمبر 2026: الأربع أعمدة المالية (المتبقي · المسدد · مخصوم بإشعار دائن · رصيد مطبّق)
    // اتشالوا من الجدول. الأرقام لسه في التصدير (`csvColumns` و`invoice-export.ts`) — التصدير مش الشاشة.
    // 8 بعد شيل عمود «#» (قرار أحمد 8 ديسمبر 2026: مفيش عمود ترقيم في أي جدول)
    expect(heads).toHaveLength(8); // تاريخ الفاتورة + الفاتورة + الأسرة + الاستحقاق + قيمة الفاتورة + حالة المستند + حالة التسوية + التحديد
    for (const gone of ['المتبقي', 'المسدد', 'مخصوم بإشعار دائن', 'رصيد مطبّق']) expect(heads).not.toContain(gone);
    expect(heads.some(h => h.includes('إشعار'))).toBe(false);
    // قرار أحمد 7 ديسمبر 2026 (سكرين شوت 9:26 م): «إرجاع لمسودة» مكانه جوّا الفاتورة، مش على صف في اللست.
    expect(host.querySelector('.billing-return-to-draft')).toBeNull();
    expect(host.textContent).not.toContain('إرجاع لمسودة');
    // وأزرار الدفع مش في هيدر القايمة: مكانها صفحة الفاتورة أو تاب المدفوعات.
    expect(host.textContent).not.toContain('تسجيل دفعة');
    expect(host.textContent).not.toContain('طلب تسجيل دفعة');
    // الصف نفسه لسه بيفتح صفحة الفاتورة.
    await act(async () => host.querySelector<HTMLElement>('table[aria-label="الفواتير"] tbody tr.lv-clickable')!.click());
    expect(fetch.mock.calls.some(([url]) => String(url).endsWith(`/billing/invoices/${id}/page`))).toBe(true);
  });
  it('provides desktop tables and mobile row cards with labelled values, actions and one gap note',async()=>{
    const row:PaymentRequest={id,family_id:family,amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z',created_at:'2026-11-12T11:00:00.000Z',status:'pending',created_by:'user:fictional-other',reason_code:null,confirmed_payment_id:null,allocations:[{invoice_id:id,amount:4800}]};
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[]}):response({rows:url.includes('/billing/payment-requests')?[row]:url.includes('/billing/payments')?[{id:payment,family_id:family,kind:'payment',amount:4800,currency:'USD',paid_at:row.paid_at}]:[invoice,{...invoice,id:payment,reference:'INV-Q69G5FAX'}],next_cursor:null}));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<Billing me={owner}/>));
    const cards=()=>Array.from(host.querySelectorAll('.billing-mobile-rows .billing-row-card'));
    const labels=(card:Element)=>Array.from(card.querySelectorAll('dt')).map(d=>d.textContent);
    // التابات بقت في شريط القسم العلوي بس (قرار أحمد 4 ديسمبر)؛ التبديل بييجي من الراوت
    const click=async(label:string)=>{await act(async()=>root.render(<Billing me={owner} initialTab={label==='المدفوعات'?'payments':'requests'}/>));await act(async()=>{});};
    const table=()=>host.querySelector('table[aria-label="الفواتير"]');expect(table()?.getAttribute('aria-label')).toBe('الفواتير');
    // الليست الموحد: صف واحد لكل فاتورة، والكروت للكانبان على الموبايل بس
    expect(host.querySelectorAll('table[aria-label="الفواتير"] tbody tr')).toHaveLength(2);
    expect(host.textContent).not.toContain(id);expect(host.textContent).toContain('فاتورة INV-Q69G5FAV');
    expect(host.querySelectorAll('table[aria-label="الفواتير"] thead th input[type="checkbox"]')).toHaveLength(1);
    expect(host.querySelector('.billing-table-note')?.textContent).toContain('الرصيد مش متاح');
    // 7 ديسمبر 2026: تاب المدفوعات بقى على الليست الكامل (مش وضع plain) — أعمدة الجدول نفسه،
    // وإجراء الصف كومبوننت زرار، والتحديث مكانه شريط التحكم (اختبار لوحده تحت).
    await click('المدفوعات');
    const payTable=()=>host.querySelector('table[aria-label="المدفوعات"]');
    expect(payTable()).not.toBeNull();
    expect(Array.from(payTable()!.querySelectorAll('thead th')).map(th=>th.textContent)).toEqual(['تاريخ الدفع (القاهرة)','رقم الدفعة','الأسرة','النوع','المبلغ','الحالة','التخصيص']);
    expect(payTable()!.querySelector('tbody tr td button')?.textContent).toBe('عرض التخصيص');
    await click('طلبات الدفع');expect(host.querySelector('.billing-desktop-rows table')?.getAttribute('aria-label')).toBe('طلبات الدفع');expect(labels(cards()[0]!)).toEqual(['المبلغ','تاريخ الدفع (القاهرة)','الحالة']);expect(Array.from(cards()[0]!.querySelectorAll('footer button')).map(b=>b.textContent)).toEqual(['التفاصيل','تأكيد','رفض']);
  });
  // 7 ديسمبر 2026: الشاشة كانت بتسجّل شريط تحكم فاضي لتاب المدفوعات، فالصفحة كانت بتطلع جدول خام
  // من غير بحث ولا فلتر ولا ترقيم في الشريط. الاختبار ده بيثبت إن الشريط بقى بيعلن محتواه.
  it('payments tab: the control panel owns search, filters and the cursor pager — never an empty panel',async()=>{
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[]}):response({rows:url.includes('/billing/payments')?[{id:payment,family_id:family,kind:'payment',amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z',reference:'PAY/2026/00001',family_name:'أسرة'}]:[invoice],next_cursor:null}));
    vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<PanelHost page="billing" args={{tab:'payments'}} onNavigate={()=>{}}><Billing me={owner} initialTab="payments"/></PanelHost>));
    await waitForToolbar();
    const panel=host.querySelector('.wahy-odoo-panel')!;
    expect(panel.textContent).toContain('العملة');
    expect(panel.textContent).toContain('من تاريخ');
    expect(panel.textContent).toContain('إلى تاريخ');
    const refresh=Array.from(panel.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='تحديث');
    expect(refresh).toBeTruthy();
    const before=fetch.mock.calls.length;
    await act(async()=>refresh!.click());
    expect(fetch.mock.calls.length).toBeGreaterThan(before);
  });
  // 8 ديسمبر 2026 (أحمد): تاب المدفوعات كان بيكتب «صفحة ١» والفواتير «١-٨٠ من ٢٣١» — ترقيمين لنفس الوظيفة.
  // السيرفر بيرجّع الإجمالي مع count=1، فالندّافة بقت تكتب المدى زي الفواتير بالظبط.
  it('payments pager writes the invoice range, not «صفحة ١», when the server returns a total',async()=>{
    const rows=[0,1,2].map(i=>({id:payment.slice(0,-1)+String(i),family_id:family,kind:'payment',amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z',reference:'PAY/2026/0000'+(i+1),family_name:'أسرة'}));
    const fetch=noDrafts(url=>response(url.includes('/billing/payments')?{rows,next_cursor:null,total:231}:{rows:[invoice],next_cursor:null,total:1}));
    vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<PanelHost page="billing" args={{tab:'payments'}} onNavigate={()=>{}}><Billing me={owner} initialTab="payments"/></PanelHost>));
    await waitForToolbar();
    const pager=host.querySelector('.control-panel-pager');
    expect(pager).toBeTruthy();
    expect(pager!.textContent).not.toContain('صفحة');
    expect(pager!.textContent).toContain('1-3');
    expect(pager!.textContent).toContain('231');
    expect(fetch.mock.calls.some(c=>String(c[0]).includes('/billing/payments')&&String(c[0]).includes('count=1'))).toBe(true);
  });
  it('shows open drafts as «مسودة» rows with no number (a draft has no invoice number) and keeps them out of the invoice counts',async()=>{
    const draftId='01ARZ3NDEKTSV4RRFFQ69G5FB1';
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[{id:draftId,family_id:family,family_name:'أسرة مسودة',due_date:'2026-12-10',currency:'USD',total:9000,status:'draft'}]}):response({rows:[{...invoice,status:'open'}],next_cursor:null,settlement_counts:{unsettled:1}}));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<PanelHost page="billing" args={{}} onNavigate={()=>{}}><Billing me={owner}/></PanelHost>));
    await waitForToolbar();
    const chips=[...host.querySelectorAll<HTMLButtonElement>('.wahy-odoo-filter-chip')].map(b=>b.textContent);
    // عقد 7 ديسمبر 2026 (طلب المنسق 4:08 م): الشرائح بقت حالات التسوية المشتقة بعدّاد من السيرفر،
    // مش العمود المخزّن. الحالة اللي عدّادها صفر مش بتتعرض، و«ملغاة» بتظهر بس لما يكون فيه ملغاة.
    expect(chips).toEqual(['الكل','غير مسددة (1)','مسودات','مراجعة مطلوبة']);
    // قرار (أ) 5 ديسمبر: جدول واحد — المسودة صف جوه جدول الفواتير بس مع فلتر «مسودات»، مفيش بلوك منفصل فوق الجدول.
    expect(host.querySelector('.billing-drafts-block')).toBeNull();
    expect(host.textContent).not.toContain('أسرة مسودة');
    const draftChip=[...host.querySelectorAll<HTMLButtonElement>('.wahy-odoo-filter-chip')].find(b=>b.textContent==='مسودات')!;
    await act(async()=>draftChip.click());await act(async()=>{});
    expect(host.textContent).toContain('أسرة مسودة');expect(host.textContent).toContain('مسودة');expect(host.textContent).not.toContain('INV-'+draftId.slice(-8));expect(host.textContent).not.toContain(draftId);
    // فلتر «مسودات» بيعرض جدول اسمه «مسودات» (نفس `ListView`، لابل تاني) — صف واحد بس.
    expect(host.querySelectorAll('table[aria-label="مسودات"] tbody tr')).toHaveLength(1);
    expect(host.textContent).toContain('أسرة مسودة');expect(host.textContent).not.toContain('فتح الفاتورة / صورة');
  });
  it('a family without a name reads «أسرة بدون اسم» on the invoice and payment cards, never «غير متاح»',async()=>{
    const meF:Me={...owner,permissions:[...owner.permissions,'families.read']};
    const fam={id:family,parent_name:null,source_key:'',stage_key:'new',priority:null,next_step:'',next_step_at:'',assignee_id:'fictional-owner',out_of_market:false,contact_opt_out:false,ads_opt_out:false,timezone:null,updated_at:'2026-11-01T00:00:00.000Z'};
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[]}):url.includes('/families')?response({families:[fam],next_cursor:null}):response({rows:url.includes('/billing/payments')?[{id:payment,family_id:family,kind:'payment',amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z',family_name:null,family_name_state:'unnamed'}]:[{...invoice,family_name:null,family_name_state:'unnamed'}],next_cursor:null}));
    vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<Billing me={meF}/>));await act(async()=>{});
    const famCells=()=>Array.from(host.querySelectorAll('.billing-family')).map(e=>e.textContent);
    expect(famCells().some(h=>h==='أسرة بدون اسم')).toBe(true);expect(famCells().some(h=>h?.includes('مش متاح'))).toBe(false);
    await act(async()=>root.render(<Billing me={meF} initialTab="payments"/>));await act(async()=>{});
    expect(famCells().some(h=>h==='أسرة بدون اسم')).toBe(true);expect(famCells().some(h=>h?.includes('مش متاح'))).toBe(false);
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
    // صف واحد لكل فاتورة في الليست الموحد
    expect(famCells().filter(h=>h==='أسرة بدون اسم')).toHaveLength(1);
    expect(famCells().filter(h=>h==='مش متاح')).toHaveLength(1);
    expect(famCells().filter(h=>h==='مخفي بطلب صاحبه')).toHaveLength(1);
  });
  // Ahmed 2:20: the invoice title itself must be tappable — a draft opens the draft editor, an issued invoice opens its detail dialog.
  it('invoice titles are tappable: draft opens the editor, issued opens the detail dialog',async()=>{
    const draftId='01ARZ3NDEKTSV4RRFFQ69G5FB2',spy=vi.fn();
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[{id:draftId,family_id:family,family_name:'أسرة مسودة',due_date:'2026-12-10',currency:'USD',total:9000,status:'draft'}]}):response({rows:[{...invoice,status:'open'}],next_cursor:null,settlement_counts:{unsettled:1}}));vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<PanelHost page="billing" args={{}} onNavigate={()=>{}}><Billing me={owner} onOpenDraftEditor={spy}/></PanelHost>));
    await waitForToolbar();
    // قرار (أ): المسودة بتظهر في الجدول مع فلتر «مسودات» بس.
    await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('.wahy-odoo-filter-chip')].find(b=>b.textContent==='مسودات')!.click());await act(async()=>{});
    const headings=()=>Array.from(host.querySelectorAll<HTMLButtonElement>('button.billing-heading-link'));
    const draftLink=headings().find(b=>b.textContent==='أسرة مسودة');expect(draftLink).toBeDefined();
    await act(async()=>draftLink!.click());expect(spy).toHaveBeenCalledWith(family,draftId);
    await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('.wahy-odoo-filter-chip')].find(b=>b.textContent==='الكل')!.click());await act(async()=>{});
    const issuedLink=headings().find(b=>b.textContent==='مش متاح');expect(issuedLink).toBeDefined();
    HTMLDialogElement.prototype.showModal||=function(this:HTMLDialogElement){this.setAttribute('open','');};HTMLDialogElement.prototype.close||=function(this:HTMLDialogElement){this.removeAttribute('open');};
    await act(async()=>issuedLink!.click());
    expect(window.location.hash).toBe('#/billing/'+id);
  });
  it('sales form never calls invoice or payment lists',async()=>{const fetch=vi.fn();vi.stubGlobal('fetch',fetch);await act(async()=>root.render(<PaymentForm me={sales} mode="request" fixedFamily={{id:family,parent_name:'أسرة تجريبية'}}/>));// عقد ٧ ديسمبر ٢٠٢٦ (عيب D): الفورم كان بيوري «وسيلة الدفع» رمادي بسبب داخلي («الـ API الحالي لا يدعم»)،
  // و«اختيار الفواتير للمبيعات لسه مش متاح». الاتنين اتشالوا: وسيلة الدفع مش حقل في الطلب أصلًا، وسطر التخصيص
  // بقى يقول اللي يتعمل. الحارس الحقيقي اللي بيفضل زي ما هو: صفر نداءات لستة الفواتير أو الدفعات.
  expect(host.textContent).not.toContain('وسيلة الدفع');expect(host.textContent).not.toContain('لسه مش متاح');expect(host.textContent).toContain('اكتب معرّف الفاتورة');expect(fetch).not.toHaveBeenCalled();await expect(requests(sales,new AbortController().signal)).rejects.toMatchObject({status:403});});

  // شريط التحكم على شاشة الفواتير: بحث برقم الفاتورة، فلاتر سريعة بدل كروت العدادات، تجميع حقيقي، وندّافة 1-80 / الإجمالي.
  it('invoices control panel: reference search, quick filters, real grouping, pager with the total',async()=>{
    const second = { ...invoice, id: payment, reference: 'INV-Q69G5FAX', status: 'paid' };
    const fetch = noDrafts(url => {
      const query = new URL(url, 'https://example.test').searchParams;
      return response(query.has('reference') ? { rows: [second], next_cursor: null, total: 1, settlement_counts: { unsettled: 100, settled_in_full: 83 } }
        : { rows: [invoice, second], next_cursor: null, total: 183, settlement_counts: { unsettled: 100, settled_in_full: 83 } });
    });
    vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<PanelHost page="billing" args={{}} onNavigate={()=>{}}><Billing me={owner}/></PanelHost>));
    await waitForToolbar();
    expect(host.querySelectorAll('.control-panel, .wahy-odoo-panel')).toHaveLength(1);
    const panel=host.querySelector('.wahy-odoo-panel')!;
    expect(panel.textContent).not.toContain('المفضلة');
    expect(panel).not.toBeNull();
    expect(panel.textContent).toContain('بحث برقم الفاتورة');
    expect([...panel.querySelectorAll('.wahy-odoo-filter-chip')].map(b=>b.textContent)).toEqual(['الكل','غير مسددة (100)','مسددة بالكامل (83)','مسودات','مراجعة مطلوبة']);
    // كروت العدادات القديمة اتشالت من الصفحة
    expect(host.querySelector('.billing-summary')).toBeNull();
    expect(host.querySelector('.billing-filter-bar, .billing-list-heading select')).toBeNull();
    // الندّافة: من-إلى من الإجمالي على نفس الفلاتر (شكل أودو §5)
    expect(visible(panel.querySelector('.wahy-odoo-range')?.textContent)).toBe('1-2 من 183');
    // الترتيب في العربي: الحاوية rtl والأرقام معزولة ltr، وإلا النطاق بيتقلب (QA 5 ديسمبر)
    expect(panel.querySelector('.wahy-odoo-range')?.getAttribute('dir')).toBe('rtl');
    // المدى الرقمي معزول بـLRI/PDI جوه نص عربي (طلب أحمد 5 ديسمبر) — الترتيب مبيقلبش.
 expect(panel.querySelector('.wahy-odoo-range')?.textContent).toContain('\u2066');
    // تجميع حقيقي: اختيار «حالة السداد» بيرسم رؤوس مجموعات
    const group=panel.querySelector('.control-panel-filter-options select') as HTMLSelectElement;
    expect([...group.querySelectorAll('option')].map(o=>o.textContent)).toEqual(['بدون تجميع','حالة السداد','العملة']);
    await act(async()=>{group.value='status';group.dispatchEvent(new Event('change',{bubbles:true}));});await act(async()=>{});
    // رأس المجموعة بعدّادها: «الاسم (العدد)» — مواصفة أودو §3
    const heads=[...host.querySelectorAll('.lv-group-row td')].map(td=>td.textContent);
    // قرار 7 ديسمبر 2026: قاموس `settlementLabels` اتوحّد على «مسددة جزئيًا» (كان «مسددة جزئيًا») — لفظ واحد في كل الشاشات والمطبوع.
    expect(heads).toEqual(['مسددة جزئيًا (1)','مسددة (1)']);
    // البحث بيروح للسيرفر برقم الفاتورة الكامل
    const search=panel.querySelector('input[type="search"]') as HTMLInputElement;
    // React بيسجّل قيمة الحقل، فلازم setter الأصلي عشان onChange يتحسب
    const setValue=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!;
    await act(async()=>{setValue.call(search,'inv-Q69G5FAX');search.dispatchEvent(new Event('input',{bubbles:true}));});await act(async()=>{});
    expect(fetch.mock.calls.map(c=>String(c[0])).some(u=>u.includes('reference=INV-Q69G5FAX'))).toBe(true);
    expect(visible(panel.querySelector('.wahy-odoo-range')?.textContent)).toBe('1-1 من 1');
    // قايمة الفلاتر تتقفل بعد ما يختار فلتر (طلب أحمد 5 ديسمبر) — في الكومبوننت المشترك نفسه
    const menu = panel.querySelector('details.control-panel-filter-menu') as HTMLDetailsElement;
    menu.open = true;
    const all = [...panel.querySelectorAll('.wahy-odoo-filter-chip')].find(b => b.textContent === 'الكل') as HTMLButtonElement;
    await act(async () => all.click());
    expect(menu.open).toBe(false);
  });
  // عيب QA R-32 (٩ ديسمبر ٢٠٢٦): التست ده كان بيثبت العيب — البانل بيقول «تفاصيل تخصيص الدفعات السابقة مش متاحة حاليًا»
  // ومن غير ما يطلب حاجة. البانل بقى بيقرا `/billing/payments/<id>/allocations` (نفس مسار شاشة التصحيحات).
  it('expanded payment reads its allocations from the server instead of the old gap message',async()=>{
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/payments/'+payment+'/allocations')
      ?response([{invoice_id:id,amount:4800,invoice_reference:'INV/2026/00247'}])
      :url.includes('/billing/invoice-drafts')?response({rows:[]})
      :response({rows:url.includes('/billing/payments')?[{id:payment,family_id:family,kind:'payment',amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z'}]:[invoice],next_cursor:null}));
    vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<Billing me={owner}/>));
    const click=async(label:string)=>{const b=Array.from(host.querySelectorAll('button')).find(b=>b.textContent===label);expect(b).toBeDefined();await act(async()=>b!.click());};
    await act(async()=>root.render(<Billing me={owner} initialTab="payments"/>));
    await act(async()=>{});
    await click('عرض التخصيص');
    await act(async()=>{await new Promise(r=>setTimeout(r,0));});
    expect(fetch.mock.calls.some(c=>String(c[0]).includes('/billing/payments/'+payment+'/allocations'))).toBe(true);
    expect(host.textContent).not.toContain('تفاصيل تخصيص الدفعات السابقة');
  });
  it('the payments tab says who can record a payment instead of hiding it silently',async()=>{
    const accountant:Me={...owner,user:{...owner.user,id:'fictional-accountant',role:'accountant'},permissions:['billing.read']};
    const fetch=vi.fn(async(url:string)=>url.includes('/billing/invoice-drafts')?response({rows:[]}):response({rows:[],next_cursor:null}));
    vi.stubGlobal('fetch',fetch);
    await act(async()=>root.render(<Billing me={accountant} initialTab="payments"/>));
    await act(async()=>{});
    expect(host.textContent).toContain('تسجيل الدفعات متاح للمالك والإدارة');
    await act(async()=>root.render(<Billing me={owner} initialTab="payments"/>));
    await act(async()=>{});
    expect(host.textContent).not.toContain('تسجيل الدفعات متاح للمالك والإدارة');
  });
  it('forbids self-decision and sales decision before fetching',async()=>{const row:PaymentRequest={id,family_id:family,amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z',created_at:'2026-11-12T11:00:00.000Z',status:'pending',created_by:'user:'+owner.user.id,reason_code:null,confirmed_payment_id:null,allocations:[{invoice_id:id,amount:4800}]};const fetch=vi.fn();vi.stubGlobal('fetch',fetch);await expect(decide(owner,row,'confirm',{},new AbortController().signal)).rejects.toMatchObject({status:403});await expect(decide(sales,row,'reject',{reason_code:'other'},new AbortController().signal)).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();});
  // عيب QA 7 ديسمبر: المبلغ فاضي وزر «مراجعة الدفعة» شغّال — الحراس لازم تقفل الزر.
  // ٩ ديسمبر ٢٠٢٦: الزرار بقى شغّال دايمًا (قرار أحمد) — الضغطة بتطلّع كل خانة ناقصة برسالتها من الكتالوج.
  // التست القديم كان بيثبت الزرار المقفول ورسالة واحدة تحت الزرار، وده السلوك اللي العقد شاله.
  it('زر المراجعة شغّال لما المبلغ فاضي، والضغطة بتطلّع رسالة تحت كل خانة ناقصة', async () => {
    await act(async () => root.render(<PaymentForm me={owner} mode="record" />));
    const submit = [...host.querySelectorAll('button')].find(b => (b.textContent ?? '').startsWith('مراجعة'))!;
    expect(submit.disabled).toBe(false);
    await act(async () => { submit.click(); });
    const inline = [...new Set([...host.querySelectorAll('.field-error, .wahy-form-field-error')].map(n => n.textContent?.trim() ?? '').filter(Boolean))];
    expect(inline).toContain('اكتب المبلغ المستلم (بالعملة المختارة).');
    expect(inline.length).toBeGreaterThan(1);
    expect(host.querySelector('[data-wahy-form-remaining]')?.textContent).toBe('ناقص ٥ حقول');
  });

  it('record requires admin and validates allocation acknowledgement',async()=>{const draft:Draft={family_id:family,amount:4800,currency:'USD',paid_at:'2026-11-12T12:00:00.000Z',idempotency_key:'00000000-0000-4000-8000-000000000001',allocations:[{invoice_id:id,amount:4800}]};const fetch=vi.fn(async()=>response({payment_id:payment,amount:4800,currency:'USD',allocations:[{invoice_id:id,amount:4700,status:'paid'}]}));vi.stubGlobal('fetch',fetch);await expect(record(sales,draft,new AbortController().signal)).rejects.toMatchObject({status:403});expect(fetch).not.toHaveBeenCalled();await expect(record(owner,draft,new AbortController().signal)).rejects.toMatchObject({status:500});});

  it('managed invoice route restores list search, quick filter and view when the shell returns from a record',async()=>{
  const open=vi.fn(),close=vi.fn(),row={...invoice,status:'open' as const};
  vi.stubGlobal('fetch',noDrafts(url=>response(url.includes('/page')?{}:{rows:[row],next_cursor:null,total:1,settlement_counts:{unsettled:1}})));
  const render=async(record?:string)=>{await act(async()=>root.render(<PanelHost page="billing" args={{}} familyId={record} onNavigate={()=>{}}><Billing me={owner} initialInvoiceId={record} onOpenInvoice={open} onCloseInvoice={close}/></PanelHost>));if(!record)await waitForToolbar();};
  await render();await act(async()=>[...host.querySelectorAll<HTMLButtonElement>('.wahy-odoo-filter-chip')].find(b=>b.textContent==='غير مسددة (1)')!.click());
  // الشريحة بتفلتر على السيرفر: الطلب بيحمل settlement=unsettled، مش فلتر محلي على الصفحة المحمّلة.
  expect(vi.mocked(globalThis.fetch).mock.calls.some(([u])=>String(u).includes('settlement=unsettled'))).toBe(true);
  const input=host.querySelector<HTMLInputElement>('.wahy-odoo-panel input[type="search"]')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'INV-Q69G5FAV');input.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>host.querySelector<HTMLButtonElement>('button.billing-heading-link')!.click());expect(open).toHaveBeenCalledWith(id,{ids:[id],scope:'loaded-page'});
  await render(id);await render();
  expect(host.querySelector<HTMLInputElement>('.wahy-odoo-panel input[type="search"]')?.value).toBe('INV-Q69G5FAV');expect([...host.querySelectorAll('.wahy-odoo-filter-chip')].find(b=>b.textContent==='غير مسددة (1)')?.getAttribute('aria-pressed')).toBe('true');
});
  it('navigates only the actually loaded invoice records and hides the pager for a direct link',async()=>{
    const rows=[{...invoice,status:'open' as const},{...invoice,id:payment,status:'open' as const,reference:'INV-Q69G5FAX'}];
    const fetch=noDrafts(url=>{
      if(url.endsWith('/page')){
        const row=rows.find(r=>url.includes('/'+r.id+'/'));
        return response({invoice:row,reference:row?.reference,family_name:null,paid_amount:0,balances:null,payments:null,credit_notes:null,chatter:null,notes:null,actions:{},lines:[]});
      }
      return response({rows,next_cursor:'another-page',total:80,settlement_counts:{unsettled:2,partially_settled:0,settled:0,void:0}});
    });
    vi.stubGlobal('fetch',fetch);
    const render=(record?:string)=>act(async()=>root.render(<PanelHost page="billing" args={{}} familyId={record} onNavigate={()=>{}}><Billing key={record ? 'direct' : 'list'} me={owner} initialInvoiceId={record}/></PanelHost>));
    await render();await waitForToolbar();
    await vi.waitFor(()=>expect(host.querySelector('table[aria-label="الفواتير"] tbody tr.lv-clickable')).not.toBeNull());
    await act(async()=>host.querySelector<HTMLElement>('table[aria-label="الفواتير"] tbody tr.lv-clickable')!.click());
    const pager=()=>host.querySelector<HTMLElement>('nav[aria-label="التنقل بين السجلات"]');
    await vi.waitFor(()=>expect(pager()?.querySelector('.wahy-odoo-range')?.textContent).toBe('1 / 2'));
    expect(pager()?.textContent).toContain('من نتائج الصفحة المفتوحة');
    const previous=()=>pager()?.querySelector<HTMLButtonElement>('[aria-label="السجل السابق"]');
    const next=()=>pager()?.querySelector<HTMLButtonElement>('[aria-label="السجل التالي"]');
    expect(previous()?.disabled).toBe(true);
    await act(async()=>next()!.click());
    await vi.waitFor(()=>expect(pager()?.querySelector('.wahy-odoo-range')?.textContent).toBe('2 / 2'));
    expect(next()?.disabled).toBe(true);
    expect(fetch.mock.calls.some(([url])=>String(url).endsWith('/'+payment+'/page'))).toBe(true);
    await act(async()=>previous()!.click());
    await vi.waitFor(()=>expect(pager()?.querySelector('.wahy-odoo-range')?.textContent).toBe('1 / 2'));
    await render(payment);
    await vi.waitFor(()=>expect(host.textContent).toContain('INV-Q69G5FAX'));
    expect(pager()).toBeNull();
  });

});
