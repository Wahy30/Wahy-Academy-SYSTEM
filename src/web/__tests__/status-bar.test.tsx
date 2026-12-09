// شريط الحالة بشكل أودو 14 — المرجع: odoo14_statusbar_reference-a091cea9.md.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusBar } from '../ui/status-bar/StatusBar';

let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); });
const render = (n: ReactNode) => act(async () => { root.render(n); });
const buttons = () => [...host.querySelectorAll('button')];

// الترتيب معكوس، الحالية btn-primary مقفولة، غير الحالية btn-secondary، والستايل المعطّل نسخة أودو.
const states = [
  { key: 'draft', label: 'مسودة' },
  { key: 'posted', label: 'معتمدة' },
  { key: 'paid', label: 'مدفوعة' },
];

describe('StatusBar', () => {
  it('بيرسم الحالات معكوسة: آخر القايمة أول زر في الـDOM', async () => {
    await render(<StatusBar states={states} current="posted" />);
    expect(buttons().map((b) => b.textContent)).toEqual(['مدفوعة', 'معتمدة', 'مسودة']);
  });
  it('الحالية btn-primary مقفولة بـaria-current=step، وغيرها btn-secondary', async () => {
    await render(<StatusBar states={states} current="posted" />);
    const current = host.querySelector('[aria-current="step"]') as HTMLButtonElement;
    expect(current.textContent).toBe('معتمدة');
    expect(current.className).toContain('btn-primary');
    expect(current.disabled).toBe(true);
    expect(current.getAttribute('aria-checked')).toBe('true');
    const others = buttons().filter((b) => b.getAttribute('aria-current') === null);
    expect(others).toHaveLength(2);
    for (const b of others) expect(b.className).toContain('btn-secondary');
  });
  it('بيمرر المفتاح لـonSelect لما الحالة قابلة للضغط', async () => {
    const onSelect = vi.fn();
    await render(<StatusBar states={states} current="draft" onSelect={onSelect} />);
    const paid = buttons().find((b) => b.textContent === 'مدفوعة')!;
    expect(paid.disabled).toBe(false);
    paid.click();
    expect(onSelect).toHaveBeenCalledWith('paid');
  });
  it('disabled: كل الحالات مقفولة وبتاخد ستايل أودو المعطّل', async () => {
    const onSelect = vi.fn();
    await render(<StatusBar states={states} current="draft" onSelect={onSelect} disabled />);
    for (const b of buttons()) expect(b.disabled).toBe(true);
    for (const b of buttons().filter((x) => x.getAttribute('aria-current') === null)) expect(b.className).toContain('disabled');
    expect(onSelect).not.toHaveBeenCalled();
  });
  it('من غير onSelect مفيش حالة قابلة للضغط (عرض بس)', async () => {
    await render(<StatusBar states={states} current="draft" />);
    for (const b of buttons()) expect(b.disabled).toBe(true);
  });
});


describe('StatusBar passive progress', () => {
  it('preserves logical order and current tone without exposing state-changing controls', async () => {
    await render(<StatusBar mode="progress" states={states} current="posted" tone="success" label="حالة السجل" />);
    expect(host.querySelector('ol')?.getAttribute('aria-label')).toBe('حالة السجل');
    expect([...host.querySelectorAll('li')].map(s => s.textContent)).toEqual(['مسودة', 'معتمدة', 'مدفوعة']);
    expect(host.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expect(host.querySelector('[aria-current="step"]')?.getAttribute('data-tone')).toBe('success');
    expect(host.querySelector('[aria-current="step"]')?.textContent).toBe('معتمدة');
    expect(host.querySelectorAll('[data-tone]')).toHaveLength(1);
    expect(buttons()).toHaveLength(0);
    await render(<StatusBar mode="progress" states={states} current="draft" tone="neutral" />);
    expect(host.querySelector('[aria-current="step"]')?.textContent).toBe('مسودة');
    expect(host.querySelector('[aria-current="step"]')?.getAttribute('data-tone')).toBe('neutral');
  });
});
