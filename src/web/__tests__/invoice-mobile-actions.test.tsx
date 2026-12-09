/// <reference types="vite/client" />
// عيب QA الموبايل 5 ديسمبر على 390 و360: صفحة الفاتورة كانت بتطلع 7 أزرار بره الشاشة
// (تسجيل دفعة، إشعار دائن، إرجاع لمسودة، تمت المراجعة، معاينة، طباعة PDF، إغلاق — آخر واحد على -804px)
// لأن الشريط كان بيمد سطر أزرار أفقي. الاختبار ده بيثبت العقد الجديد: زرار «إجراءات» واحد بيفتح شيت،
// وكل الأفعال لسه في الشجرة (مفيش فعل ضاع)، والـEscape بيقفل الشيت.
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RecordStatusBar } from '../../web/form/RecordStatusBar';
import { invoiceBarSteps } from '../../modules/billing/settlement-labels';
import { FormStatusbar } from '../form/FormStatusbar';
import { WizardStepBar } from '../form';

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
  root.render(<RecordStatusBar {...invoiceBarSteps('issued')} label="حالة الفاتورة" actionsLabel="إجراءات الفاتورة">{labels.map(l => <button key={l} type="button">{l}</button>)}</RecordStatusBar>);
});
const toggle = () => host.querySelector<HTMLButtonElement>('.wahy-form-actions-toggle')!;
const bar = () => host.querySelector<HTMLElement>('.wahy-form-statusbar')!;

it('الشريط بيبدأ مقفول، وكل الإجراءات موجودة جوه الشيت مش على سطر بيتحرك', async () => {
  await render();
  expect(bar().getAttribute('data-actions')).toBe('closed');
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
  expect(toggle().textContent).toBe('إجراءات');
  // كل الأفعال لسه في الشجرة — اللم بيتعمل بـCSS، مفيش فعل اتشال
  const sheet = host.querySelector<HTMLElement>('.wahy-form-state-actions')!;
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
  await act(async () => { root.render(<RecordStatusBar {...invoiceBarSteps('void')} label="حالة الفاتورة" actionsLabel="إجراءات الفاتورة" />); });
  expect(host.querySelector('.wahy-form-actions-toggle')).toBeNull();
  expect(host.querySelector('.wahy-form-state-actions')).toBeNull();
  // قرار اللجنة 7 ديسمبر 2026: الشريط مش قايمة ثابتة — الفاتورة الملغاة بتعرض حالة المستند بس.
  expect([...host.querySelectorAll('.wahy-form-state')].map(s => s.textContent)).toEqual(['ملغاة']);
});

it('generic statusbar is independent from billing, preserves readonly states and caller-owned action semantics', async () => {
  const onAction = vi.fn();
  await act(async () => { root.render(<FormStatusbar states={[{key:'pending',label:'قيد المراجعة'},{key:'approved',label:'معتمد'}]} activeKey="pending" statusLabel="حالة التقرير" actionsLabel="إجراءات التقرير"><button type="button" disabled onClick={onAction}>اعتماد</button></FormStatusbar>); });
  expect(host.querySelector('ol')?.getAttribute('aria-label')).toBe('حالة التقرير');
  expect(host.querySelector('[aria-current="step"]')?.textContent).toBe('قيد المراجعة');
  expect(host.querySelector('ol button')).toBeNull();
  const action = host.querySelector<HTMLButtonElement>('.wahy-form-state-actions button')!;
  expect(action.disabled).toBe(true); await act(async () => action.click()); expect(onAction).not.toHaveBeenCalled();
  expect(host.querySelector('.wahy-form-state-actions')?.getAttribute('aria-label')).toBe('إجراءات التقرير');
  await act(async () => toggle().click());
  await act(async () => { root.render(<FormStatusbar states={[{key:'pending',label:'قيد المراجعة'},{key:'approved',label:'معتمد'}]} activeKey="approved" statusLabel="حالة التقرير" actionsLabel="إجراءات التقرير" />); });
  expect(toggle()).toBeNull(); expect(bar().getAttribute('data-actions')).toBe('closed');
  expect(host.querySelector('[aria-current="step"]')?.textContent).toBe('معتمد');
});

it('Escape جوه حوار مفتوح من الشيت بيقفل الحوار بس والشيت يفضل مفتوح عشان التركيز يرجع لزرار الإجراء (G-02)', async () => {
  await render();
  await act(async () => { toggle().click(); });
  const dlg = document.createElement('dialog'); dlg.setAttribute('open', ''); const inner = document.createElement('button'); dlg.appendChild(inner); document.body.appendChild(dlg);
  inner.focus();
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(bar().getAttribute('data-actions')).toBe('open');
  dlg.remove();
  host.querySelector<HTMLButtonElement>('.wahy-form-state-actions button')!.focus();
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(bar().getAttribute('data-actions')).toBe('closed');
});

it('wizard progress renders passive steps without a record action menu', async () => {
  const steps = [{ key: '1', label: 'First' }, { key: '2', label: 'Second' }];
  await act(async () => { root.render(<WizardStepBar steps={steps} active="2" label="Progress" />); });
  expect(host.querySelector('ol')?.getAttribute('aria-label')).toBe('Progress');
  expect(host.querySelector('[aria-current="step"]')?.textContent).toBe('Second');
  expect(host.querySelector('.wahy-form-state-actions')).toBeNull();
  expect(host.querySelector('.wahy-form-actions-toggle')).toBeNull();
  expect(host.querySelector('ol button')).toBeNull();
});
