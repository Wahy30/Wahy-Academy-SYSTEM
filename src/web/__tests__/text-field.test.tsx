import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TextField } from '../form/TextField';

let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe('TextField — غلاف حوالى FormField', () => {
  it('الليبل مربوط بالحقل، والتلميح والخطأ والسبب موصولين بنفس الحقل', () => {
    act(() => root.render(<TextField label="اسم الحساب" value="x" onChange={() => {}} help="اسم يظهر في التقارير." error="الاسم مطلوب." reason="مقفول: الحساب مؤرشف." disabled />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(host.querySelector('label')?.getAttribute('for')).toBe(input.id);
    const ids = input.getAttribute('aria-describedby')!.split(' ');
    expect(ids).toHaveLength(3);
    expect(ids.map((i) => host.querySelector('#' + i)?.textContent)).toEqual(['مقفول: الحساب مؤرشف.', 'اسم يظهر في التقارير.', 'الاسم مطلوب.']);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.disabled).toBe(true);
  });
  it('بيمرّر نوع الحقل و dir، والكتابة بتبلّغ بالقيمة', () => {
    const seen: string[] = [];
    act(() => root.render(<TextField label="المبلغ" value="" onChange={(v) => seen.push(v)} type="number" inputMode="decimal" dir="ltr" />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(input.type).toBe('number');
    expect(input.getAttribute('inputmode')).toBe('decimal');
    expect(input.dir).toBe('ltr');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => { setter.call(input, '120'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(seen).toEqual(['120']);
  });
  it('بيمرّر pattern للمتصفح عشان التحقق الأصلي يفضل شغال', () => {
    act(() => root.render(<TextField label="الكود" value="" onChange={() => {}} inputMode="numeric" maxLength={6} pattern={"\\d{6}"} />));
    const input = host.querySelector<HTMLInputElement>('input')!;
    expect(input.getAttribute('pattern')).toBe('\\d{6}');
  });
});
