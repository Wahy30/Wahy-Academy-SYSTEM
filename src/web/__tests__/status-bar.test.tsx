// شريط الحالة بشكل أودو 14 — المرجع: odoo14_statusbar_reference-a091cea9.md.
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StatusBar } from '../status-bar/StatusBar';

let host: HTMLDivElement, root: Root;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); });
const render = (n: ReactNode) => act(async () => { root.render(n); });
const buttons = () => [...host.querySelectorAll('button')];

// الترتيب معكوس، الحالية `is-current` مقفولة، غير الحالية `is-other`. (7 ديسمبر 2026: شيلنا btn-primary/btn-secondary
// لأن `.btn-secondary` بتاعتنا أخضر براند، والشريط بقى بكلاساته وألوانه الصريحة.)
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
  it('الحالية is-current مقفولة بـaria-current=step، وغيرها is-other', async () => {
    await render(<StatusBar states={states} current="posted" />);
    const current = host.querySelector('[aria-current="step"]') as HTMLButtonElement;
    expect(current.textContent).toBe('معتمدة');
    expect(current.className).toContain('is-current');
    expect(current.disabled).toBe(true);
    expect(current.getAttribute('aria-checked')).toBe('true');
    const others = buttons().filter((b) => b.getAttribute('aria-current') === null);
    expect(others).toHaveLength(2);
    for (const b of others) expect(b.className).toContain('is-other');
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
