/// <reference types="vite/client" />
// الشاتر الموحد (قرار الأغلبية 5 ديسمبر 2026): عمود يمين فوق 1400px وتحت الفورم تحت كده، ومعه composer
// بيتكلم في نفس مسار الشاتر — تعليق عام (message) وملاحظة داخلية (note). الاختبار ده بيثبت السلوك
// (القراءة والكتابة بالنوع الصح) والقاعدة البصرية (البريك بوينت + ترتيب العمود في RTL).
import { readFileSync } from 'node:fs';
import { URL as NodeURL } from 'node:url';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Me } from '../api';
import { ROLE_GRANTS } from '../../contracts/permissions';
import { Chatter } from '../../modules/chatter/ui/Chatter';
import { ChatterAside } from '../../modules/chatter/ui/ChatterAside';

const me = (): Me => ({ user: { id: 'fictional-owner', name: 'اسم تجريبي', username: 'fake', role: 'owner', totp_enabled: true, mfa_required: false }, permissions: Object.keys(ROLE_GRANTS.owner) });
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });

let host: HTMLDivElement, root: Root;
const calls: { url: string; method: string; body: unknown }[] = [];
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  calls.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method, body });
    if (method === 'DELETE') return json({ id: url.split('/').at(-1), deleted: true });
    if (method === 'GET') return json({ rows: [
      { id: 'm1', kind: 'message', body: 'تعليق قديم على الفاتورة', author: 'user:u1', author_name: 'منى', created_at: '2026-12-04T09:00:00.000Z', meta: null },
      { id: 's1', kind: 'system', body: 'الفاتورة اتصدرت', author: 'system', author_name: null, created_at: '2026-12-03T09:00:00.000Z', meta: null },
    ], next: null });
    return json({ id: 'new1', kind: (body as { kind: string }).kind, body: (body as { body: string }).body, author: 'user:fictional-owner', author_name: null, created_at: '2026-12-05T10:00:00.000Z', meta: null }, 201);
  }));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = async (node: React.ReactNode) => { await act(async () => root.render(node)); await act(async () => {}); };
const type = async (value: string) => {
  const area = host.querySelector('textarea')!;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(area, value); area.dispatchEvent(new window.Event('input', { bubbles: true })); });
};
const click = async (el: Element) => { await act(async () => { (el as HTMLElement).click(); }); };
const btnByText = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === text)!;

it('بيعرض الخط الزمني من مسار الشاتر', async () => {
  await render(<Chatter me={me()} entityType="invoice" entityId="inv-1" />);
  expect(host.textContent).toContain('تعليق قديم على الفاتورة');
  expect(host.textContent).toContain('منى');
  expect(host.textContent).toContain('الفاتورة اتصدرت');
  expect(calls[0]!.url).toBe('/api/chatter/invoice/inv-1');
});

it('صف نظام بيحمل صاحبه وفروق الحقول: الاسم صاحب السطر، ومن X إلى Y لكل حقل', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json({ rows: [
    { id: 's1', kind: 'system', body: 'أنشأ الفاتورة', author: 'module:billing', author_name: 'أحمد', created_at: '2026-12-07T19:00:00.000Z', meta: [
      { field: 'actor', label: 'أنشأها', from: null, to: 'user:u_ahmed' },
      { field: 'status', label: 'الحالة', from: 'مسودة', to: 'صادرة' },
      { field: 'reference', label: 'الرقم', from: null, to: 'INV/2026/00192' },
    ] },
  ], next: null })));
  await render(<Chatter me={me()} entityType="invoice" entityId="inv-1" />);
  expect(host.textContent).toContain('أنشأ الفاتورة');
  expect(host.querySelector('.chatter-body b')?.textContent).toBe('أحمد');
  const rowsMeta = [...host.querySelectorAll('.chatter-meta-row')].map(r => [r.querySelector('dt')?.textContent, r.querySelector('dd')?.textContent]);
  expect(rowsMeta).toEqual([['الحالة', 'من مسودة إلى صادرة'], ['الرقم', 'INV/2026/00192']]);
  // مدخل الفاعل بيبقى صاحب السطر — مش سطر فرق حقل.
  expect(host.textContent).not.toContain('أنشأها');
});

it('التعليق العام بيتبعت بنوع message والملاحظة الداخلية بنوع note', async () => {
  await render(<Chatter me={me()} entityType="invoice" entityId="inv-1" />);
  await type('سؤال للأسرة عن الدفعة');
  await click(btnByText('إرسال التعليق'));
  const post = calls.find(c => c.method === 'POST')!;
  expect(post.url).toBe('/api/chatter/invoice/inv-1');
  expect(post.body).toEqual({ kind: 'message', body: 'سؤال للأسرة عن الدفعة' });
  expect(host.textContent).toContain('التعليق اتحفظ.');

  await click(btnByText('ملاحظة داخلية'));
  await type('العميل وعد بالدفع الأسبوع الجاي');
  await click(btnByText('إضافة الملاحظة'));
  const posts = calls.filter(c => c.method === 'POST');
  expect(posts.at(-1)!.body).toEqual({ kind: 'note', body: 'العميل وعد بالدفع الأسبوع الجاي' });
  expect(host.textContent).toContain('الملاحظة اتضافت.');
});

it('مابيبعتش نص فاضي، وبيرجع رسالة مفهومة لو الكتابة اترفضت', async () => {
  let posts = 0;
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
    if ((init?.method ?? 'GET').toUpperCase() === 'GET') return json({ rows: [], next: null });
    posts += 1;
    return json({ error: { code: 'forbidden', message: 'x' } }, 403);
  }));
  await render(<Chatter me={me()} entityType="invoice" entityId="inv-1" />);
  expect(btnByText('إرسال التعليق').disabled).toBe(true);
  await click(btnByText('إرسال التعليق'));
  expect(posts).toBe(0); // زرار معطّل: مفيش نص يتبعت
  await type('تعليق');
  await click(btnByText('إرسال التعليق'));
  expect(posts).toBe(1);
  expect(host.querySelector('[role="status"]')?.textContent ?? '').not.toBe('');
});

// The shared CSS owns geometry; feature files supply the same record identities as before.
const css = readFileSync(new NodeURL('../form/form.css', import.meta.url), 'utf8');
it('الشاتر يمين عند عرض حاوية 1260 وتحت الفورم قبل كده', () => {
  expect(css).toMatch(/\.wahy-form-layout\s*\{[^}]*grid-template-areas:\s*"main"\s*"aside"/);
  expect(css).toMatch(/\.wahy-form-layout\s*\{[^}]*direction:\s*ltr/);
  expect(css).toMatch(/@container wahy-form \(min-width: 1260px\)\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,var\(--wahy-form-main-track\)\) minmax\(0,var\(--wahy-form-aside-track\)\)/);
  expect(css).toMatch(/grid-template-areas:\s*"main aside"/);
});
it('عمود الشاتر مستقل: ارتفاعه من الشاشة، واللي بيتمرر هو قايمته — مش المستند', () => {
  // قرار أحمد 7 ديسمبر 2026 (فيديو 8:49 م، «الشاتر مستقل بنفسه»): قبل كده `max-height:none; overflow:visible`
  // فبين 1260 و1533 العمود كان بيتمرر مع الصفحة (قياس على حاوية 1400: scrollTop 0→500 خلّى top الشاتر 0→−500).
  // قرار أحمد 7 ديسمبر 2026 (بعد قياس الستيدج): القايمة نفسها مالهاش سكرول — العمود هو اللي بيسكرول.
  // قبل كده كانت `max-height: 60vh; overflow-y: auto` فبتعمل شريط تالت جوه عمود بيسكرول (3 بكسل على 1920).
  expect(css).toMatch(/\.chatter-list\s*\{[^}]*max-height:\s*none;\s*overflow:\s*visible/);
  // قياس الصفحة الحقيقية (7 ديسمبر 2026 على d2fe64ff): العمود كان `overflow: hidden` وscrollHeight 1482
  // مقابل clientHeight 882 — 600 بكسل من سجل التغييرات مش موجودة ومش قابلة للوصول. العمود بيسكرول جوّه نفسه.
  expect(css).toMatch(/\.wahy-form-view\[data-record\] \.wahy-form-aside\s*\{[^}]*display:\s*flex[^}]*overflow-y:\s*auto/);
  expect(css).toMatch(/\.wahy-form-view\[data-record\] \.wahy-form-aside \.chatter\s*\{[^}]*flex:\s*1 1 auto[^}]*min-block-size:\s*0/);
  // قرار أحمد 7 ديسمبر 2026: القايمة مالهاش سكرول خاص — العمود هو اللي بيسكرول (كانت بتعمل شريط تالت 3 بكسل).
  expect(css).toMatch(/\.wahy-form-view\[data-record\] \.wahy-form-aside \.chatter-list\s*\{[^}]*overflow:\s*visible/);
  expect(css).not.toMatch(/\.wahy-form-view\[data-record\] \.wahy-form-aside \.chatter-list\s*\{[^}]*overflow-y:\s*auto/);
  // قرار ٧ ديسمبر ٢٠٢٦ (شريط ١٥px على شاشة أحمد): عمود المستند مالهوش سكرول داخلي خالص —
  // السكرول على حاوية العرض (.wahy-form-view)، والـaside هو اللي بيسكرول لوحده وبيبقى sticky.
  // 8 ديسمبر 2026: عمود المستند بقى `overflow: clip` (مش `visible`) — نفس المعنى: مفيش سكرول داخلي في العمود،
  // والسكرول على `.wahy-form-sheet-background` جوه العمود. الشرط اللي يهم: مفيش `overflow-y: auto` على main.
  expect(css).toMatch(/@container wahy-form \(min-width: 1260px\)\s*\{[\s\S]*?\.wahy-form-main\s*\{[^}]*overflow:\s*(visible|clip)/);
  expect(css).not.toMatch(/\.wahy-form-layout\[data-has-aside=true\] > \.wahy-form-main \{[^}]*overflow-y:\s*auto/);
  // 8 ديسمبر 2026 (662134fc): العمود مبقاش `position: sticky` — السكرول بقى على صفحة السجل، والعمود بيسكرول
  // جوّه نفسه، والمستند بيسكرول في `.wahy-form-sheet-background`. الشرط اللي يهم: العمود لسه بيسكرول لوحده.
  expect(css).not.toMatch(/\.wahy-form-view\[data-record\] \.wahy-form-aside \{[^}]*position:\s*sticky/);
  expect(css).toMatch(/\.wahy-form-view\[data-record\] \.wahy-form-layout\[data-has-aside=true\] > \.wahy-form-main > \.wahy-form-sheet-background \{[^}]*overflow-y:\s*auto/);
  expect(css).toMatch(/\.wahy-form-view\[data-record\] \.wahy-form-aside \{[^}]*overflow-y:\s*auto/);
});

it('صفحة الفاتورة ومحرر المسودة الاتنين بيركّبوا عمود الشاتر المركزي', () => {
  const page = readFileSync(new NodeURL('../../modules/billing/ui/invoice/InvoicePageScreen.tsx', import.meta.url), 'utf8');
  const editor = readFileSync(new NodeURL('../../modules/billing/ui/invoice/IssueInvoice.tsx', import.meta.url), 'utf8');
  expect(page).toMatch(/<FormViewLayout[\s\S]*?aside=\{data && doc && canReadChatter\(me,[^)]*\) && <ChatterAside/);
  expect(page).toMatch(/entityType=\{isDraft \? 'invoice_draft' : 'invoice'\}/);
  expect(editor).toMatch(/<FormViewLayout[\s\S]*?aside=\{chatterDraftId&&canReadChatter\(me,'invoice_draft'\)/);
  expect(editor).toMatch(/entityType="invoice_draft"/);
  const family = readFileSync(new NodeURL('../../modules/families/ui/FamilyDetail.tsx', import.meta.url), 'utf8');
  // 8 ديسمبر 2026: العمود بقى بيتعلّم `record` كمان (شريط حالة السجل + اتجاه الـaside) — التست كان على الشكل القديم.
  expect(family).toMatch(/<FormViewLayout (?:record )?aside=\{resource\.status==='ready'&&canReadChatter\(me,'family'\)&&<ChatterAside/);
  expect(family).toContain('<FormSheet>');expect(family).not.toContain('className="record-layout"');
  const layout = readFileSync(new NodeURL('../form/FormViewLayout.tsx', import.meta.url), 'utf8');
  expect(layout.indexOf('wahy-form-main')).toBeLessThan(layout.indexOf('wahy-form-aside'));
});

it('زر حذف بيبعت DELETE وبيشيل الصف من الخط الزمني', async () => {
  await render(<Chatter me={me()} entityType="invoice" entityId="inv-1" />);
  const del = host.querySelector('.chatter-delete')!;
  expect(del.textContent).toBe('حذف');
  await click(del);
  const call = calls.find(c => c.method === 'DELETE')!;
  expect(call.url).toBe('/api/chatter/invoice/inv-1/m1');
  expect(host.textContent).not.toContain('تعليق قديم على الفاتورة');
  expect(host.textContent).toContain('التعليق اتشال من السجل.');
});

function fakeViewport(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', () => ({ get matches() { return matches; }, addEventListener: (_: string, fn: () => void) => listeners.add(fn), removeEventListener: (_: string, fn: () => void) => listeners.delete(fn) }));
  return async (value: boolean) => { await act(async () => { matches = value; listeners.forEach(fn => fn()); }); };
}
it('ChatterAside preserves composer and scroll, refreshes on actual reopen, not on a resize while open', async () => {
  const resize = fakeViewport(false);
  await render(<ChatterAside me={me()} entityType="family" entityId="f1" />);
  expect(calls).toHaveLength(0);
  await click(host.querySelector('.record-aside-toggle')!);
  await click(btnByText('ملاحظة داخلية')); await type('مسودة غير محفوظة');
  const area = host.querySelector('textarea'), list = host.querySelector('.chatter-list');
  if (list) await act(async () => { list.scrollTop = 20; list.dispatchEvent(new Event('scroll')); });
  const count = calls.length;
  await resize(true);
  expect(host.querySelector('textarea')).toBe(area); expect(host.querySelector('.chatter-list')).toBe(list);
  expect(calls).toHaveLength(count);
  await resize(false); expect(calls).toHaveLength(count);
  expect(host.querySelector('.record-aside-toggle')?.getAttribute('aria-expanded')).toBe('false');
  await click(host.querySelector('.record-aside-toggle')!);
  expect(host.querySelector('textarea')).toBe(area); expect(area?.value).toBe('مسودة غير محفوظة');
  expect(btnByText('ملاحظة داخلية').getAttribute('aria-pressed')).toBe('true');
  expect(host.querySelector('.chatter-list')).toBe(list); if (list) expect(list.scrollTop).toBe(20);
  expect(calls).toHaveLength(count + 1);
  await click(host.querySelector('.record-aside-toggle')!); expect(calls).toHaveLength(count + 1);
  await click(host.querySelector('.record-aside-toggle')!);
  expect(host.querySelector('textarea')).toBe(area); expect(calls).toHaveLength(count + 2);
  expect(calls.every(c => c.method === 'GET' && c.url === '/api/chatter/family/f1')).toBe(true);
});
it('permission changes can mount/unmount the aside without hook-order failures or unauthorized reads', async () => {
  fakeViewport(true);
  const denied = { ...me(), permissions: [] };
  await render(<ChatterAside me={denied} entityType="family" entityId="f1" />);
  expect(host.querySelector('aside')).toBeNull(); expect(calls).toHaveLength(0);
  await render(<ChatterAside me={me()} entityType="family" entityId="f1" />);
  expect(calls).toHaveLength(1); await type('سر خاص بالسجل');
  await render(<ChatterAside me={denied} entityType="family" entityId="f1" />);
  expect(host.querySelector('aside')).toBeNull(); expect(calls).toHaveLength(1);
  await render(<ChatterAside me={me()} entityType="family" entityId="f1" />);
  expect(host.querySelector('textarea')?.value).toBe('');
});
it('record change resets composer and ignores a late GET for the previous record', async () => {
  const pending: ((response: Response) => void)[] = [];
  vi.stubGlobal('fetch', vi.fn((_: string, _init?: RequestInit) => new Promise<Response>(resolve => pending.push(resolve))));
  await render(<Chatter me={me()} entityType="invoice" entityId="old" />);
  await type('مسودة قديمة'); await click(btnByText('ملاحظة داخلية'));
  await render(<Chatter me={me()} entityType="invoice" entityId="new" />);
  expect(host.querySelector('textarea')?.value).toBe(''); expect(btnByText('تعليق عام').getAttribute('aria-pressed')).toBe('true');
  expect(pending).toHaveLength(2);
  await act(async () => pending[1]!(json({rows:[],next:null})));
  await act(async () => pending[0]!(json({rows:[{id:'old',kind:'message',body:'بيانات السجل القديم',author:'user:u1',author_name:'قديم',created_at:'2026-12-04T09:00:00.000Z',meta:null}],next:null})));
  expect(host.textContent).not.toContain('بيانات السجل القديم');
});
it('StrictMode effect replay does not discard the live response', async () => {
  const { StrictMode } = await import('react');
  await render(<StrictMode><Chatter me={me()} entityType="invoice" entityId="i1" /></StrictMode>);
  expect(host.textContent).toContain('تعليق قديم على الفاتورة');
});

const timelineRow = (id: string, body: string) => ({ id, kind:'message', body, author:'user:u1', author_name:'منى', created_at:'2026-12-04T09:00:00.000Z', meta:null });
const timelineResponse = (...rows: ReturnType<typeof timelineRow>[]) => json({rows,next:null});
it('reopen fetches fresh timeline, hides stale rows during loading, and preserves the editable draft', async () => {
  fakeViewport(false);
  const pending: { resolve: (response: Response) => void; signal?: AbortSignal | null }[] = [];
  vi.stubGlobal('fetch', vi.fn((_: string, init?: RequestInit) => new Promise<Response>(resolve => pending.push({resolve,signal:init?.signal}))));
  await render(<ChatterAside me={me()} entityType="family" entityId="f1" />);
  const toggle = () => host.querySelector('.record-aside-toggle')!;
  await click(toggle()); expect(pending).toHaveLength(1);
  await act(async () => pending[0]!.resolve(timelineResponse(timelineRow('old','السجل القديم'))));
  await click(btnByText('ملاحظة داخلية')); await type('مسودة محفوظة في الذاكرة');
  await click(toggle()); await click(toggle()); expect(pending).toHaveLength(2);
  expect(host.textContent).not.toContain('السجل القديم');
  expect(host.textContent).toContain('جارٍ تحميل السجل'); expect(btnByText('إضافة الملاحظة').disabled).toBe(true);
  expect(host.querySelector('textarea')?.value).toBe('مسودة محفوظة في الذاكرة');
  await click(toggle()); expect(pending[1]!.signal?.aborted).toBe(true);
  await click(toggle()); expect(pending).toHaveLength(3);
  await act(async () => pending[2]!.resolve(timelineResponse(timelineRow('new','السجل الحديث'))));
  await act(async () => pending[1]!.resolve(timelineResponse(timelineRow('late','رد متأخر'))));
  expect(host.textContent).toContain('السجل الحديث'); expect(host.textContent).not.toContain('رد متأخر');
  expect(host.querySelector('textarea')?.value).toBe('مسودة محفوظة في الذاكرة'); expect(btnByText('ملاحظة داخلية').getAttribute('aria-pressed')).toBe('true');
  expect(btnByText('إضافة الملاحظة').disabled).toBe(false);
});
it('failed refresh hides previous rows, exposes an error and retries at the next reopen', async () => {
  fakeViewport(false);
  let reads = 0;
  vi.stubGlobal('fetch', vi.fn(async () => { reads++; if (reads === 2) return json({error:{code:'internal'}},500); return timelineResponse(timelineRow(String(reads),'سجل ' + reads)); }));
  await render(<ChatterAside me={me()} entityType="family" entityId="f1" />);
  const toggle = () => host.querySelector('.record-aside-toggle')!;
  await click(toggle()); await type('نص لم يرسل'); expect(host.textContent).toContain('سجل 1');
  await click(toggle()); await click(toggle());
  expect(host.querySelector('[role="alert"]')?.textContent).toBeTruthy(); expect(host.textContent).not.toContain('سجل 1'); expect(host.querySelector('textarea')?.value).toBe('نص لم يرسل');
  await click(toggle()); await click(toggle()); expect(reads).toBe(3); expect(host.querySelector('[role="alert"]')).toBeNull(); expect(host.textContent).toContain('سجل 3');
});
it.each(['POST','DELETE'] as const)('reopen waits for pending %s before refreshing and cannot resurrect a stale row', async method => {
  fakeViewport(false);
  let reads = 0, finish: ((response: Response) => void) | undefined;
  const original = timelineRow('original','تعليق سابق'), added = timelineRow('added','تعليق جديد');
  vi.stubGlobal('fetch', vi.fn((_: string, init?: RequestInit) => {
    if (init?.method === method) return new Promise<Response>(resolve => { finish = resolve; });
    reads++; return Promise.resolve(reads === 1 ? timelineResponse(original) : method === 'POST' ? timelineResponse(added,original) : timelineResponse());
  }));
  await render(<ChatterAside me={me()} entityType="family" entityId="f1" />);
  const toggle = () => host.querySelector('.record-aside-toggle')!;
  await click(toggle()); await type('تعليق جديد');
  await click(method === 'POST' ? btnByText('إرسال التعليق') : host.querySelector('.chatter-delete')!);
  expect(finish).toBeDefined();
  await click(toggle()); await click(toggle());
  expect(reads).toBe(1); expect(host.textContent).not.toContain('تعليق سابق'); expect(btnByText('إرسال التعليق').disabled).toBe(true);
  await act(async () => finish!(method === 'POST' ? json(added,201) : json({id:'original',deleted:true})));
  expect(reads).toBe(2);
  if (method === 'POST') { expect(host.querySelector('textarea')?.value).toBe(''); expect(host.querySelectorAll('.chatter-item')).toHaveLength(2); expect(host.textContent).toContain('تعليق جديد'); }
  else { expect(host.querySelector('textarea')?.value).toBe('تعليق جديد'); expect(host.textContent).not.toContain('تعليق سابق'); expect(host.querySelectorAll('.chatter-item')).toHaveLength(0); }
});

it('loads older pages with the exact encoded cursor, retains newer rows and deduplicates IDs', async () => {
  const a=timelineRow('m_b','الأحدث'), b=timelineRow('m_a','الأقدم'), cursor=a.created_at+'|'+a.id;
  const fetch=vi.fn(async (url:string)=>url.includes('?before=')?json({rows:[a,b],next:null}):json({rows:[a],next:cursor}));
  vi.stubGlobal('fetch',fetch);
  await render(<Chatter me={me()} entityType="invoice" entityId="i1"/>);
  await type('مسودة غير مرسلة'); await click(btnByText('عرض الرسائل الأقدم'));
  expect(fetch.mock.calls.map(([url])=>url)).toEqual(['/api/chatter/invoice/i1','/api/chatter/invoice/i1?before='+encodeURIComponent(cursor)]);
  expect(host.querySelectorAll('.chatter-item')).toHaveLength(2); expect(host.textContent).toContain('الأحدث'); expect(host.textContent).toContain('الأقدم');
  expect(host.querySelector('textarea')?.value).toBe('مسودة غير مرسلة'); expect(btnByText('عرض الرسائل الأقدم')).toBeUndefined();
});
it('failed older-page request keeps current messages and permits retry; a refresh aborts stale older requests', async () => {
  const latest=timelineRow('latest','السجل الحالي'), fresh=timelineRow('fresh','السجل الجديد'), cursor=latest.created_at+'|'+latest.id;
  let attempts=0, reads=0; let finish:((r:Response)=>void)|undefined; let signal:AbortSignal|null|undefined;
  vi.stubGlobal('fetch',vi.fn((url:string,init?:RequestInit)=>{
    if (!url.includes('?before=')) return Promise.resolve(++reads===1?json({rows:[latest],next:cursor}):timelineResponse(fresh));
    if (++attempts===1) return Promise.resolve(json({error:{code:'internal'}},500));
    signal=init?.signal; return new Promise<Response>(resolve=>{finish=resolve;});
  }));
  const show=(refreshVersion:number)=>render(<Chatter me={me()} entityType="invoice" entityId="i1" refreshVersion={refreshVersion}/>);
  await show(0); await click(btnByText('عرض الرسائل الأقدم'));
  expect(host.querySelector('[role="alert"]')).not.toBeNull(); expect(host.textContent).toContain('السجل الحالي');
  await click(btnByText('عرض الرسائل الأقدم')); expect(finish).toBeDefined();
  await show(1); expect(signal?.aborted).toBe(true);
  await act(async()=>finish!(timelineResponse(timelineRow('late','صفحة قديمة متأخرة'))));
  expect(host.textContent).toContain('السجل الجديد'); expect(host.textContent).not.toContain('صفحة قديمة متأخرة'); expect(host.querySelector('[role="alert"]')).toBeNull();
});

it('read-only and revoked record grants hide editing and remove timeline without another request',async()=>{
  const actor=me(),readOnly={...actor,permissions:['chatter.read','billing.read']};
  await render(<Chatter me={actor} entityType="invoice" entityId="fixture"/>);await type('fixture draft');
  await render(<Chatter me={readOnly} entityType="invoice" entityId="fixture"/>);expect(host.textContent).toContain('تعليق قديم على الفاتورة');expect(host.querySelector('.chatter-composer,.chatter-delete')).toBeNull();
  const n=calls.length;await render(<Chatter me={{...readOnly,permissions:['chatter.read']}} entityType="invoice" entityId="fixture"/>);expect(host.querySelector('.chatter')).toBeNull();expect(calls).toHaveLength(n);expect(calls.every(c=>c.method==='GET')).toBe(true);
});


it('legacy invoice notes do not hide central system diffs; only exact audit IDs deduplicate', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json({ rows: [
    { id: 'audit:a1', kind: 'system', body: 'حدث مركزي', author: 'user:fake', author_name: 'موظف تجريبي', created_at: '2026-12-07T10:00:00Z', meta: [{field:'status',label:'الحالة',from:'مسودة',to:'صادرة'}] },
    { id: 's2', kind: 'system', body: 'حدث مستقل', author: 'system', author_name: null, created_at: '2026-12-07T09:00:00Z', meta: null },
  ], next: null })));
  await render(<ChatterAside presentation="always" me={me()} entityType="invoice" entityId="inv-1" extra={[
    {id:'a1',at:'2026-12-07T10:00:00Z',text:'نسخة قديمة من الحدث',note:false},
    {id:'n1',at:'2026-12-07T08:00:00Z',text:'ملاحظة قديمة محفوظة',note:true},
    {id:'a2',at:'2026-12-07T09:00:00Z',text:'حدث قديم بدون مقابل مركزي',note:false},
  ]}/>);
  expect(host.textContent).toContain('من مسودة إلى صادرة');
  expect(host.textContent).toContain('حدث مستقل');
  expect(host.textContent).toContain('ملاحظة قديمة محفوظة');
  expect(host.textContent).toContain('حدث قديم بدون مقابل مركزي');
  expect(host.textContent).not.toContain('نسخة قديمة من الحدث');
  expect(host.querySelectorAll('aside .chatter')).toHaveLength(1);
  expect(host.querySelector('.record-aside-toggle')).toBeNull();
});
