// كمبوننت الزراير الموحّد (قرار أحمد 7 ديسمبر 2026).
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionBar, ActionButton, LOCAL_ACTION } from '../ui/actions';

let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); });
const render = (n: ReactNode) => act(async () => { root.render(n); });
const buttons = () => [...host.querySelectorAll('button')];
const byName = (t: string) => buttons().find(b => b.textContent === t)!;

describe('ActionButton', () => {
  it('visible=false ← مبيترسمش خالص', async () => {
    await render(<ActionButton action={{ visible: false, allowed: false }} label="تسجيل دفعة" onClick={vi.fn()} />);
    expect(host.innerHTML).toBe('');
  });
  it('مقفول ← سطر السبب تحت الزرار ومربوط بيه', async () => {
    await render(<ActionButton action={{ visible: true, allowed: false, reason: 'الفترة مقفولة.' }} label="إرجاع لمسودة" onClick={vi.fn()} />);
    const b = byName('إرجاع لمسودة');
    expect(b.disabled).toBe(true);
    expect(document.getElementById(b.getAttribute('aria-describedby')!)!.textContent).toBe('الفترة مقفولة.');
  });
  it('busy ← مقفول من غير سطر سبب', async () => {
    await render(<ActionButton action={LOCAL_ACTION} busy label="طباعة" onClick={vi.fn()} />);
    expect(byName('طباعة').disabled).toBe(true);
    expect(host.querySelector('[role="status"]')).toBeNull();
  });
});

describe('ActionBar', () => {
  const names = () => buttons().map(b => [b.textContent, b.getAttribute('data-tone')]);
  it('ترتيب ثابت: أساسي ← ثانوي ← خطر ← أدوات، والمخفي مش بيتعد', async () => {
    await render(<ActionBar>
      <ActionButton key="close" tone="utility" action={LOCAL_ACTION} label="إغلاق" onClick={vi.fn()} />
      <ActionButton key="del" tone="danger" action={LOCAL_ACTION} label="حذف" onClick={vi.fn()} />
      <ActionButton key="hidden" action={{ visible: false, allowed: false }} label="مخفي" onClick={vi.fn()} />
      <ActionButton key="sec" action={LOCAL_ACTION} label="ثانوي" onClick={vi.fn()} />
      <ActionButton key="main" tone="primary" action={LOCAL_ACTION} label="أساسي" onClick={vi.fn()} />
      {false}
    </ActionBar>);
    expect(names()).toEqual([['أساسي', 'primary'], ['ثانوي', 'secondary'], ['حذف', 'danger'], ['إغلاق', 'utility']]);
  });
  it('مفيش أساسي مسموح ← أول ثانوي مسموح بياخد شكل الأساسي، والأساسي المقفول بيرجع ثانوي', async () => {
    await render(<ActionBar>
      <ActionButton key="main" tone="primary" action={{ visible: true, allowed: false, reason: 'لا' }} label="إصدار" onClick={vi.fn()} />
      <ActionButton key="a" action={{ visible: true, allowed: false, reason: 'لا' }} label="أ" onClick={vi.fn()} />
      <ActionButton key="b" action={LOCAL_ACTION} label="ب" onClick={vi.fn()} />
    </ActionBar>);
    expect(names()).toEqual([['إصدار', 'secondary'], ['أ', 'secondary'], ['ب', 'primary']]);
  });
});
