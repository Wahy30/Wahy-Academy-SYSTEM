import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionButton } from '../ui/actions';

let host: HTMLDivElement, root: Root;
const blocked = { visible: true, allowed: false, reason: 'الكتابة في الشاشة دي للمالك بس.' };
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const described = () => { const b = host.querySelector('button')!; const id = b.getAttribute('aria-describedby')!; return { button: b, text: host.querySelector('#' + id)?.textContent ?? null, id }; };

describe('ActionButton — سطر السبب', () => {
  it('الافتراضي: السبب سطر ظاهر وموصول بالزرار', () => {
    act(() => root.render(<ActionButton action={blocked} label="حفظ" onClick={() => {}} />));
    const d = described();
    expect(d.button.disabled).toBe(true);
    expect(d.text).toBe('الكتابة في الشاشة دي للمالك بس.');
    expect(host.querySelector('.disabled-reason')).not.toBeNull();
  });
  it('reasonVisible={false}: مفيش سطر ظاهر، والسبب لسه موصول ومقروء', () => {
    act(() => root.render(<ActionButton action={blocked} label="حفظ" onClick={() => {}} reasonVisible={false} />));
    const d = described();
    expect(d.button.disabled).toBe(true);
    expect(host.querySelector('.disabled-reason')).toBeNull();
    expect(d.text).toBe('الكتابة في الشاشة دي للمالك بس.');
    expect(host.querySelector('#' + d.id)!.className).toBe('visually-hidden');
  });
  it('زرار مسموح: مفيش سبب ومفيش وصف حتى مع reasonVisible={false}', () => {
    act(() => root.render(<ActionButton action={{ visible: true, allowed: true }} label="حفظ" onClick={() => {}} reasonVisible={false} />));
    expect(host.querySelector('button')!.hasAttribute('aria-describedby')).toBe(false);
    expect(host.querySelector('.disabled-reason')).toBeNull();
  });
});
