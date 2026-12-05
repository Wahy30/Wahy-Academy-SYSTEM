/// <reference types="vite/client" />
// عيب QA الموبايل 5 ديسمبر على 390 و360: صفحة الفاتورة كانت بتطلع 7 أزرار بره الشاشة
// (تسجيل دفعة، إشعار دائن، إرجاع لمسودة، تمت المراجعة، معاينة، طباعة PDF، إغلاق — آخر واحد على -804px)
// لأن الشريط كان بيمد سطر أزرار أفقي. الاختبار ده بيثبت العقد الجديد: زرار «إجراءات» واحد بيفتح شيت،
// وكل الأفعال لسه في الشجرة (مفيش فعل ضاع)، والـEscape بيقفل الشيت.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InvoiceStatusBar } from '../../modules/billing/ui/invoice/InvoiceStatusBar';

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); });

const labels = ['تسجيل دفعة', 'إضافة إشعار دائن', 'إرجاع لمسودة', 'تمت المراجعة', 'معاينة الصورة', 'طباعة PDF', 'إغلاق'];
const render = async () => act(async () => {
  root.render(<InvoiceStatusBar state="paid">{labels.map(l => <button key={l} type="button">{l}</button>)}</InvoiceStatusBar>);
});
const toggle = () => host.querySelector<HTMLButtonElement>('.inv-actions-toggle')!;
const bar = () => host.querySelector<HTMLElement>('.invoice-statusbar')!;

it('الشريط بيبدأ مقفول، وكل الإجراءات موجودة جوه الشيت مش على سطر بيتحرك', async () => {
  await render();
  expect(bar().getAttribute('data-actions')).toBe('closed');
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
  expect(toggle().textContent).toBe('إجراءات');
  // كل الأفعال لسه في الشجرة — اللم بيتعمل بـCSS، مفيش فعل اتشال
  const sheet = host.querySelector<HTMLElement>('.inv-state-actions')!;
  expect([...sheet.querySelectorAll('button')].map(b => b.textContent)).toEqual(labels);
  expect(toggle().getAttribute('aria-controls')).toBe(sheet.id);
  expect(sheet.id.length).toBeGreaterThan(0);
  expect(sheet.getAttribute('role')).toBe('group');
  expect(sheet.getAttribute('aria-label')).toBe('إجراءات الفاتورة');
});

it('الضغط على «إجراءات» بيفتح الشيت وبيفتحه تاني بيقفله', async () => {
  await render();
  await act(async () => { toggle().click(); });
  expect(bar().getAttribute('data-actions')).toBe('open');
  expect(toggle().getAttribute('aria-expanded')).toBe('true');
  expect(toggle().textContent).toBe('إخفاء الإجراءات');
  await act(async () => { toggle().click(); });
  expect(bar().getAttribute('data-actions')).toBe('closed');
});

it('Escape بيقفل الشيت', async () => {
  await render();
  await act(async () => { toggle().click(); });
  expect(bar().getAttribute('data-actions')).toBe('open');
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(bar().getAttribute('data-actions')).toBe('closed');
});

it('شريط بلا أزرار (مسودة بلا إجراءات) مبيطلعش زرار «إجراءات» أصلاً', async () => {
  await act(async () => { root.render(<InvoiceStatusBar state="void" />); });
  expect(host.querySelector('.inv-actions-toggle')).toBeNull();
  expect(host.querySelector('.inv-state-actions')).toBeNull();
  expect([...host.querySelectorAll('.inv-state')].map(s => s.textContent)).toEqual(['مسودة', 'غير مسددة', 'مسددة جزئيًا', 'مسددة', 'ملغاة']);
});
